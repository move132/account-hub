package dreamina

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"
)

func TestAssetPaginationAcceptsProviderRepresentations(t *testing.T) {
	cases := []struct {
		name     string
		offset   int
		next     any
		more     any
		wantNext int
		wantMore bool
	}{
		{"numeric", 10, float64(12), true, 12, true},
		{"large_number", 0, float64(1_000_000), true, 1_000_000, true},
		{"timestamp_cursor", 0, float64(1_777_777_777_777), float64(1), 1_777_777_777_777, true},
		{"descending_cursor", 200, float64(100), true, 100, true},
		{"number_string", 0, "1000000", "true", 1_000_000, true},
		{"json_number", 0, json.Number("1000000"), json.Number("1"), 1_000_000, true},
		{"null", 10, nil, nil, 11, false},
		{"empty", 10, "", "", 11, false},
		{"false_string", 10, "12", "false", 12, false},
		{"zero_string", 10, "12", "0", 12, false},
		{"one_string", 10, "12", "1", 12, true},
		{"whitespace", 10, " 12 ", " true ", 12, true},
		{"integer", 10, 12, 1, 12, true},
		{"terminal_sentinel", 10, float64(-1), false, 11, false},
		{"fractional_optional_offset", 10, 12.5, false, 11, false},
		{"unknown_optional_metadata", 10, []any{}, map[string]any{}, 11, false},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			entries := []any{map[string]any{"id": "a1", "provider_field": "preserved"}}
			raw := map[string]any{"asset_list": entries, "next_offset": test.next, "has_more": test.more, "extra": "preserved"}
			original := map[string]any{"asset_list": entries, "next_offset": test.next, "has_more": test.more, "extra": "preserved"}
			page, err := NormalizeAssetPage(raw, test.offset)
			if err != nil {
				t.Fatalf("valid assets rejected: %v", err)
			}
			if page.NextOffset != test.wantNext || page.HasMore != test.wantMore || len(page.Items) != 1 {
				t.Fatalf("page=%+v want next=%d more=%t", page, test.wantNext, test.wantMore)
			}
			legacy, ok := page.Legacy.(map[string]any)
			if !ok || legacy["next_offset"] != test.wantNext || legacy["has_more"] != test.wantMore || !reflect.DeepEqual(legacy["asset_list"], entries) || legacy["extra"] != "preserved" {
				t.Fatalf("legacy pagination does not match normalized page: %#v", page.Legacy)
			}
			if !reflect.DeepEqual(raw, original) {
				t.Fatal("normalizing a page mutated the provider payload")
			}
		})
	}
}

func TestAssetPaginationMissingMetadataAndInvalidContent(t *testing.T) {
	page, err := NormalizeAssetPage(map[string]any{"asset_list": []any{}}, 20)
	if err != nil || page.NextOffset != 20 || page.HasMore {
		t.Fatalf("empty page: %+v %v", page, err)
	}
	for _, raw := range []any{
		nil,
		map[string]any{"error": "failed"},
		map[string]any{"asset_list": "invalid"},
		map[string]any{"asset_list": []any{"invalid"}},
	} {
		if _, err := NormalizeAssetPage(raw, 0); err == nil {
			t.Fatalf("invalid content accepted: %#v", raw)
		}
	}
}

func TestAssetPageHasStablePagination(t *testing.T) {
	raw := map[string]any{"asset_list": []any{map[string]any{"id": "a1", "provider_field": "kept"}}, "has_more": true, "next_offset": float64(12)}
	page, err := NormalizeAssetPage(raw, 10)
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != "a1" || page.NextOffset != 12 || !page.HasMore || page.Legacy == nil {
		t.Fatalf("page=%+v err=%v", page, err)
	}
	if _, err := NormalizeAssetPage(map[string]any{"error": "bad"}, 0); err == nil {
		t.Fatal("accepted malformed asset response")
	}
	if _, err := NormalizeAssetPage(errors.New("not a page"), 0); err == nil {
		t.Fatal("accepted non-object page")
	}
}
