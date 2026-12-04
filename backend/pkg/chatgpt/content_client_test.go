package chatgpt

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"account-hub/pkg/upstream"
)

func contentTestClient(t *testing.T, handler http.HandlerFunc) *Client {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	upstreamClient := upstream.NewBrowserClient(upstream.NoProxy(), 2*time.Second, 2)
	t.Cleanup(upstreamClient.CloseIdleConnections)
	return NewClientWithBase(upstreamClient, server.URL)
}

func TestContentClientStorageListsAndConversations(t *testing.T) {
	client := contentTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer private-access" || r.Header.Get("Origin") == "" || r.Header.Get("X-Openai-Target-Path") != r.URL.Path {
			t.Error("missing account authorization or ChatGPT request headers")
		}
		switch r.URL.Path {
		case "/backend-api/files/library/storage/usage":
			if !strings.HasSuffix(r.Referer(), "/library") {
				t.Error("storage referer missing")
			}
			_ = json.NewEncoder(w).Encode(` {"used_bytes":2048,"allowed_bytes":1024,"breakdown_by_file_type":[{"file_type":"image","count":2,"used_bytes":2048}],"access_token":"private-access","session_token":"private-session"} `)
		case "/backend-api/files/library/nodes":
			if r.URL.Query().Get("categories") != "image" || r.URL.Query().Get("cursor") != "opaque+/= cursor" {
				t.Error("library cursor was changed")
			}
			_, _ = io.WriteString(w, `{"items":[{"id":"libfile_1","file_id":"file_1","name":"图片.png","parent_directory_id":"root","file_size_bytes":2048}],"cursor":null}`)
		case "/backend-api/conversations":
			if r.URL.Query().Get("offset") != "30" || r.URL.Query().Get("limit") != "30" || r.URL.Query().Get("is_archived") != "false" || r.URL.Query().Get("order") != "updated" {
				t.Error("conversation pagination changed")
			}
			_, _ = io.WriteString(w, `{"conversations":[{"id":"conversation-1","title":"问候","create_time":1700000000}],"total_count":"31"}`)
		default:
			http.NotFound(w, r)
		}
	})
	ctx := context.Background()
	usage, err := client.StorageUsage(ctx, "private-access")
	if err != nil || usage.UsedBytes != 2048 || usage.RemainingBytes != 0 || !usage.IsOverLimit || len(usage.BreakdownByFileType) != 1 {
		t.Fatalf("usage=%+v err=%v", usage, err)
	}
	files, err := client.LibraryFiles(ctx, "private-access", "opaque+/= cursor")
	if err != nil || len(files.Items) != 1 || files.Cursor != "" {
		t.Fatalf("files=%+v err=%v", files, err)
	}
	conversations, err := client.Conversations(ctx, "private-access", 30, 30)
	if err != nil || conversations.Total == nil || *conversations.Total != 31 || conversations.NextOffset != 31 || conversations.HasMore || conversations.Items[0].CreateTime != "2023-11-14T22:13:20Z" {
		t.Fatalf("conversations=%+v err=%v", conversations, err)
	}
}

func TestContentClientConversationHeaders(t *testing.T) {
	client := contentTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/backend-api/conversation/conversation-1" || r.Header.Get("X-Openai-Target-Route") != "/backend-api/conversation/{conversation_id}" {
			t.Error("wrong conversation route")
		}
		_, _ = io.WriteString(w, `{"title":"空会话","mapping":{}}`)
	})
	detail, err := client.Conversation(context.Background(), "private-access", "conversation-1")
	if err != nil || detail.ID != "conversation-1" || detail.Title != "空会话" || detail.Messages == nil {
		t.Fatalf("detail=%+v err=%v", detail, err)
	}
	if _, err := client.Conversation(context.Background(), "private-access", "../me"); err == nil {
		t.Fatal("accepted invalid conversation ID")
	}
}

func TestLibraryDeletionPartialFailureAndValidation(t *testing.T) {
	var calls atomic.Int32
	client := contentTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Method != http.MethodPost || r.URL.Query().Get("soft_delete") != "true" || r.URL.Query().Get("parent_directory_id") != "directory" || r.Header.Get("Authorization") != "Bearer private-access" {
			t.Error("invalid deletion request")
		}
		switch {
		case strings.Contains(r.URL.Path, "libfile_ok/"):
			if r.URL.Query().Get("file_name") != "a & b.png" {
				t.Error("file name was not encoded correctly")
			}
			_, _ = io.WriteString(w, "data: {\"status\":\"success\"}\n\n")
		case strings.Contains(r.URL.Path, "libfile_stream/"):
			_, _ = io.WriteString(w, "data: {\"success\":false,\"error\":\"private-access\"}\n\n")
		default:
			w.WriteHeader(http.StatusServiceUnavailable)
		}
	})
	files := []DeleteLibraryFile{
		{LibraryFileID: "libfile_ok", FileID: "file_1", ParentDirectoryID: "directory", FileName: "a & b.png"},
		{LibraryFileID: "libfile_stream", FileID: "file_2", ParentDirectoryID: "directory", FileName: "stream.png"},
		{LibraryFileID: "libfile_fail", FileID: "file_3", ParentDirectoryID: "directory", FileName: "failed.png"},
	}
	result, err := client.DeleteLibraryFiles(context.Background(), "private-access", files)
	if err != nil || result.DeletedCount != 1 || result.FailureCount != 2 || calls.Load() != 3 || result.DeletedLibraryFileIDs[0] != "libfile_ok" {
		t.Fatalf("result=%+v calls=%d err=%v", result, calls.Load(), err)
	}
	encoded, _ := json.Marshal(result)
	if strings.Contains(string(encoded), "private-access") {
		t.Fatal("deletion response leaked upstream content")
	}
	invalidCases := [][]DeleteLibraryFile{
		nil,
		{files[0], files[0]},
		{{LibraryFileID: "../other", FileID: "file_1", ParentDirectoryID: "directory", FileName: "bad.png"}},
		make([]DeleteLibraryFile, 101),
	}
	for _, invalid := range invalidCases {
		if _, err := client.DeleteLibraryFiles(context.Background(), "private-access", invalid); err == nil {
			t.Fatal("accepted invalid deletion input")
		}
	}
	if calls.Load() != 3 {
		t.Fatal("invalid input issued upstream mutations")
	}
}

func TestContentImageAndRedirectProtection(t *testing.T) {
	for _, mode := range []string{"image", "foreign_url", "userinfo", "wrong_path", "redirect", "svg"} {
		t.Run(mode, func(t *testing.T) {
			var unexpected atomic.Int32
			foreign := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { unexpected.Add(1); w.WriteHeader(200) }))
			defer foreign.Close()
			client := contentTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("Authorization") != "Bearer private-access" {
					t.Error("missing image authorization")
				}
				if strings.HasPrefix(r.URL.Path, "/backend-api/files/download/") {
					target := "http://" + r.Host + "/backend-api/estuary/content?sig=private-signature"
					switch mode {
					case "foreign_url":
						target = foreign.URL + "/backend-api/estuary/content"
					case "userinfo":
						target = strings.Replace(target, "http://", "http://user:secret@", 1)
					case "wrong_path":
						target = "http://" + r.Host + "/backend-api/estuary/content-other"
					}
					_ = json.NewEncoder(w).Encode(map[string]string{"download_url": target})
					return
				}
				if mode == "redirect" {
					http.Redirect(w, r, foreign.URL, http.StatusFound)
					return
				}
				if mode == "svg" {
					w.Header().Set("Content-Type", "image/svg+xml")
					_, _ = io.WriteString(w, "<svg/>")
					return
				}
				if r.URL.Query().Get("sig") != "private-signature" || !strings.Contains(r.Header.Get("Accept"), "image/") {
					t.Error("image query or headers lost")
				}
				w.Header().Set("Content-Type", "image/png")
				_, _ = w.Write([]byte{137, 80, 78, 71})
			})
			image, err := client.ContentImage(context.Background(), "private-access", "file_abc")
			if mode == "image" {
				if err != nil || image.ContentType != "image/png" || image.DataURL != "data:image/png;base64,iVBORw==" {
					t.Fatalf("image=%+v err=%v", image, err)
				}
			} else if err == nil {
				t.Fatalf("accepted unsafe image mode %s", mode)
			}
			if unexpected.Load() != 0 {
				t.Fatal("followed an untrusted image URL or redirect")
			}
		})
	}
}

func TestContentImagePreservesSignedDownloadURL(t *testing.T) {
	for _, field := range []string{"download_url", "url"} {
		t.Run(field, func(t *testing.T) {
			const signedPath = "/backend-api/estuary/content?id=file_abc&ts=1700000000&sig=private%2fsignature%3d&name=image%20one.png&part=2&part=1"
			var downloads atomic.Int32
			client := contentTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				switch r.URL.Path {
				case "/backend-api/files/download/file_abc":
					_ = json.NewEncoder(w).Encode(map[string]string{field: "http://" + r.Host + signedPath})
				case "/backend-api/estuary/content":
					downloads.Add(1)
					if r.RequestURI != signedPath {
						http.Error(w, "invalid URL signature", http.StatusForbidden)
						return
					}
					if r.Header.Get("Authorization") != "Bearer private-access" || r.Header.Get("X-Openai-Target-Path") != r.URL.Path || r.Header.Get("X-Openai-Target-Route") != r.URL.Path {
						t.Error("signed image request lost authorization or route headers")
					}
					w.Header().Set("Content-Type", "image/png")
					_, _ = w.Write([]byte{137, 80, 78, 71})
				default:
					http.NotFound(w, r)
				}
			})
			image, err := client.ContentImage(context.Background(), "private-access", "file_abc")
			if err != nil || image.DataURL != "data:image/png;base64,iVBORw==" || downloads.Load() != 1 {
				t.Fatalf("signed image download failed: downloads=%d err=%v", downloads.Load(), err)
			}
		})
	}
}

func TestContentRejectsMalformedResponses(t *testing.T) {
	for _, body := range []string{`null`, `"oops"`, `{"items":{}}`, `<html>challenge</html>`} {
		t.Run(fmt.Sprintf("body=%s", body), func(t *testing.T) {
			client := contentTestClient(t, func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, body) })
			if _, err := client.Conversations(context.Background(), "private-access", 0, 30); upstream.Code(err) != upstream.InvalidResponse {
				t.Fatalf("err=%v", err)
			}
		})
	}
}
