package dataset

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

const goodJSON = `{"id":"one","from":"a","to":"b","from_client":"x","to_client":"y","amount_minor":10000,"currency":"RUB","occurred_at":"2025-01-02T03:04:05+03:00"}`

func TestParseQuality(t *testing.T) {
	duplicate := goodJSON
	conflict := strings.ReplaceAll(strings.ReplaceAll(goodJSON, "one", "two"), `"x"`, `"z"`)
	missing := strings.ReplaceAll(goodJSON, `"y"`, `null`)
	invalid := strings.ReplaceAll(goodJSON, `10000`, `12.5`)
	badDate := strings.ReplaceAll(goodJSON, `+03:00`, "")
	badCurrency := strings.ReplaceAll(goodJSON, `"RUB"`, `"?"`)
	badIP := strings.TrimSuffix(goodJSON, "}") + `,"ip":"host"}`
	unrelated := strings.NewReplacer("one", "three", `"a"`, `"d"`, `"b"`, `"e"`, `"x"`, `"k"`, `"y"`, `"m"`).Replace(goodJSON)
	input := "[" + strings.Join([]string{goodJSON, duplicate, conflict, missing, invalid, badDate, badCurrency, badIP, unrelated}, ",") + "]"
	result, err := Parse([]byte(input), "json")
	if err != nil {
		t.Fatal(err)
	}
	want := Quality{Total: 9, Valid: 1, Missing: 1, Invalid: 4, Conflict: 2, Duplicates: 1}
	if result.Quality != want || len(result.Transfers) != 1 || result.Transfers[0].ID != "three" || len(result.Issues) != 8 {
		t.Fatalf("got %+v, want quality %+v and only three", result, want)
	}
	for i, issue := range result.Issues {
		if issue.Row != i+1 || issue.Reason == "" {
			t.Fatalf("issue %d = %+v", i, issue)
		}
	}
}

func TestParseCSV(t *testing.T) {
	input := "currency,occurred_at,amount_minor,to_client,from_client,to,from,id,ip\n" +
		"RUB,2025-01-02T03:04:05Z,42,y,x,b,a,one,2001:db8::1\n" +
		"RUB,2025-01-02T03:04:05Z,42\n"
	result, err := Parse([]byte(input), "csv")
	if err != nil || result.Quality.Valid != 1 || result.Quality.Invalid != 1 || result.Issues[0].Row != 3 {
		t.Fatalf("parse = %+v, %v", result, err)
	}
	encoded, err := CSV(result.Transfers)
	if err != nil {
		t.Fatal(err)
	}
	roundTrip, err := Parse(encoded, "csv")
	if err != nil || !reflect.DeepEqual(roundTrip.Transfers, result.Transfers) {
		t.Fatalf("round-trip = %+v, %v", roundTrip, err)
	}
}

func TestParseLimitsAndBrokenInput(t *testing.T) {
	input := []byte("[" + strings.Repeat("{},", 5000) + "{}]")
	if _, err := Parse(input, "json"); err == nil {
		t.Fatal("expected row limit error")
	}
	for _, broken := range []string{"null", "[", "[{}]{}", "[{]"} {
		if _, err := Parse([]byte(broken), "json"); err == nil {
			t.Errorf("accepted broken JSON %q", broken)
		}
	}
	result, err := Parse([]byte("["+strings.Repeat("{},", 59)+"{}]"), "json")
	if err != nil || result.Quality.Missing != 60 || result.Transfers == nil || len(result.Transfers) != 0 || len(result.Issues) != 50 {
		t.Fatalf("parse = %+v, %v", result, err)
	}
}

func TestParseRejectsUnsafeIdentifiersAndAmounts(t *testing.T) {
	tests := map[string]string{
		"slash in ID":         strings.ReplaceAll(goodJSON, `"one"`, `"one/two"`),
		"dot ID":              strings.ReplaceAll(goodJSON, `"one"`, `"."`),
		"dotdot ID":           strings.ReplaceAll(goodJSON, `"one"`, `".."`),
		"oversized ID":        strings.ReplaceAll(goodJSON, "one", strings.Repeat("a", 97)),
		"oversized account":   strings.ReplaceAll(goodJSON, `"a"`, `"`+strings.Repeat("а", 65)+`"`),
		"control in client":   strings.ReplaceAll(goodJSON, `"x"`, `"x\u0000"`),
		"control in device":   strings.TrimSuffix(goodJSON, "}") + `,"device":" a\n"}`,
		"outside safe amount": strings.ReplaceAll(goodJSON, "10000", "9007199254740992"),
	}
	for name, row := range tests {
		t.Run(name, func(t *testing.T) {
			got, err := Parse([]byte("["+row+"]"), "json")
			if err != nil || got.Quality.Invalid != 1 || got.Quality.Valid != 0 {
				t.Fatalf("parse = %+v, %v", got, err)
			}
		})
	}
	boundary := strings.NewReplacer("one", "a._-9"+strings.Repeat("z", 91), "10000", "9007199254740991").Replace(goodJSON)
	got, err := Parse([]byte("["+boundary+"]"), "json")
	if err != nil || got.Quality.Valid != 1 {
		t.Fatalf("boundary parse = %+v, %v", got, err)
	}
}

func TestParseRejectsUnrecognizedCSVHeader(t *testing.T) {
	for _, csv := range []string{"", "\n", "device,ip\nfoo,192.0.2.1\n", "unknown,data\nvalue,point\n", "id,id"} {
		if _, err := Parse([]byte(csv), "csv"); err == nil {
			t.Errorf("accepted unrecognized header in %q", csv)
		}
	}
	got, err := Parse([]byte("id\nop1\n"), "csv")
	if err != nil || got.Quality.Missing != 1 {
		t.Fatalf("partial header parse = %+v, %v", got, err)
	}
}

func TestGenerateReproducibleExperiment(t *testing.T) {
	clean, truth := Generate(41, 5, false)
	raw, rawTruth := Generate(41, 5, true)
	again, againTruth := Generate(41, 5, false)
	if !reflect.DeepEqual(clean, again) || !reflect.DeepEqual(truth, againTruth) || !reflect.DeepEqual(truth, rawTruth) {
		t.Fatal("experiment varies across equivalent runs")
	}
	other, _ := Generate(42, 5, false)
	if reflect.DeepEqual(clean, other) {
		t.Fatal("different seeds produced identical transfers")
	}
	for label, transfers := range map[string][]Transfer{"clean": clean, "raw": raw} {
		t.Run(label, func(t *testing.T) {
			data, err := json.Marshal(transfers)
			if err != nil {
				t.Fatal(err)
			}
			result, err := Parse(data, "json")
			if err != nil {
				t.Fatal(err)
			}
			if label == "clean" && result.Quality.Valid != len(clean) {
				t.Fatalf("quality = %+v", result.Quality)
			}
			if label == "raw" && (result.Quality.Missing == 0 || result.Quality.Invalid == 0 || result.Quality.Duplicates == 0) {
				t.Fatalf("quality = %+v", result.Quality)
			}
		})
	}
	ids := map[string]bool{}
	for _, transfer := range clean {
		if ids[transfer.ID] {
			t.Fatalf("repeated clean ID: %q", transfer.ID)
		}
		ids[transfer.ID] = true
	}
	counts := map[string]int{}
	labelled := map[string]bool{}
	for _, c := range truth {
		counts[c.Rule]++
		for _, id := range c.IDs {
			if labelled[id] || !ids[id] {
				t.Fatalf("unexpected labelled ID: %q", id)
			}
			labelled[id] = true
		}
	}
	for _, rule := range []string{"cycle", "transit", "shared"} {
		if counts[rule] < 5 {
			t.Errorf("rule %q cases = %d, want at least 5", rule, counts[rule])
		}
	}
}
