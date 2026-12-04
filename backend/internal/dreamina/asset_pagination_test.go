package dreamina

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"account-hub/internal/settings"
	dreaminasdk "account-hub/pkg/dreamina"
	"account-hub/pkg/upstream"
)

func TestAssetsHTTPNormalizesActualJSONPagination(t *testing.T) {
	cases := []struct {
		name, body string
		wantNext   int
		wantMore   bool
	}{
		{"large_numeric_cursor", `{"data":{"asset_list":[{"id":"a1","image":{"prompt":"preserved"}}],"next_offset":1777777777777,"has_more":1}}`, 1_777_777_777_777, true},
		{"nullable_terminal_cursor", `{"data":{"asset_list":[{"id":"a1","image":{"prompt":"preserved"}}],"next_offset":null,"has_more":"false"}}`, 1, false},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			upstreamServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/mweb/v1/get_asset_list" {
					t.Errorf("unexpected provider path %s", r.URL.Path)
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(test.body))
			}))
			defer upstreamServer.Close()
			db, _, service := operationFixture(t, controlledClient{})
			client := upstream.NewClient(settings.NewRepository(db), time.Second, 0)
			defer client.CloseIdleConnections()
			service.client = dreaminasdk.NewClientWithBases(client, upstreamServer.URL, upstreamServer.URL, upstreamServer.URL, "Asia/Shanghai")
			account, err := service.Create(context.Background(), CreateInput{Email: "assets@example.com", Password: "test-password", SessionID: "test-session"})
			if err != nil {
				t.Fatal(err)
			}
			request := httptest.NewRequest(http.MethodGet, "/assets?offset=0&count=50", nil)
			request.SetPathValue("id", account.ID)
			response := httptest.NewRecorder()
			NewHandler(service, nil, nil).Assets(response, request)
			var envelope struct {
				Success bool `json:"success"`
				Data    struct {
					Assets map[string]any `json:"assets"`
					Page   AssetPage      `json:"page"`
				} `json:"data"`
			}
			if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
				t.Fatal(err)
			}
			if response.Code != http.StatusOK || !envelope.Success {
				t.Fatalf("valid provider page failed: %d %s", response.Code, response.Body.String())
			}
			if envelope.Data.Page.NextOffset != test.wantNext || envelope.Data.Page.HasMore != test.wantMore || envelope.Data.Assets["next_offset"] != float64(test.wantNext) || envelope.Data.Assets["has_more"] != test.wantMore {
				t.Fatalf("pagination contracts disagree: %s", response.Body.String())
			}
			entries, ok := envelope.Data.Assets["asset_list"].([]any)
			if !ok || len(entries) != 1 || entries[0].(map[string]any)["image"].(map[string]any)["prompt"] != "preserved" {
				t.Fatalf("legacy asset content lost: %s", response.Body.String())
			}
		})
	}
}
