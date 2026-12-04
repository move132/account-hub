package chatgpt

import (
	"encoding/json"
	"testing"
)

func TestConversationCurrentBranchAndFallbackOrdering(t *testing.T) {
	if text, assets := normalizeMessageContent(""); text != "" || len(assets) != 0 {
		t.Fatal("empty text became a visible chat message")
	}
	var payload map[string]any
	err := json.Unmarshal([]byte(`{
  "title":"对话", "current_node":"answer", "mapping": {
    "root":{"parent":null,"message":{"content":{"parts":["hidden"]},"metadata":{"is_visually_hidden_from_conversation":true}}},
    "question":{"parent":"root","message":{"id":"q","author":{"role":"user"},"create_time":1700000000,"content":{"parts":["看看图片",{"content_type":"image_asset_pointer","asset_pointer":"sediment://file_abc"},{"content_type":"image_asset_pointer","asset_pointer":"sediment://file_abc"}]}}},
    "old":{"parent":"question","message":{"id":"old","author":{"role":"assistant"},"content":"wrong branch"}},
    "answer":{"parent":"question","message":{"id":"a","author":{"role":"assistant"},"create_time":1700000000.25,"content":{"parts":[{"text":"<script>literal text</script>"}]}}}
  }}
`), &payload)
	if err != nil {
		t.Fatal(err)
	}
	detail, err := normalizeConversation(payload, "conversation-1")
	if err != nil || len(detail.Messages) != 2 || detail.Messages[0].ID != "q" || detail.Messages[1].ID != "a" || len(detail.Messages[0].Assets) != 1 || detail.Messages[1].Content != "<script>literal text</script>" {
		t.Fatalf("detail=%+v err=%v", detail, err)
	}
	delete(payload, "current_node")
	delete(contentObject(payload["mapping"]), "old")
	detail, err = normalizeConversation(payload, "conversation-1")
	if err != nil || len(detail.Messages) != 2 || detail.Messages[0].ID != "q" || detail.Messages[1].ID != "a" {
		t.Fatalf("fallback ordering failed: %+v err=%v", detail, err)
	}
	payload["current_node"] = "answer"
	contentObject(contentObject(payload["mapping"])["root"])["parent"] = "answer"
	detail, err = normalizeConversation(payload, "conversation-1")
	if err != nil || len(detail.Messages) != 2 {
		t.Fatalf("cycle handling failed: %+v err=%v", detail, err)
	}
}

func TestDeletionResponseMustNotAcceptErrorPages(t *testing.T) {
	for _, body := range []string{`<html>Login required</html>`, "{\n  \"success\": false\n}", "data: {\"error\":{\"message\":\"failed\"}}\n\n"} {
		if !deletionReportedError([]byte(body)) {
			t.Fatalf("accepted deletion response: %s", body)
		}
	}
	if deletionReportedError([]byte(`{"success":true,"error":false}`)) {
		t.Fatal("rejected a successful deletion response")
	}
}
