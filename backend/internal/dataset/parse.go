package dataset

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/netip"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/currency"
)

const (
	MaxRows          = 5000
	maxIssues        = 50
	requiredColumns  = 8
	maxIDBytes       = 96
	maxIdentityBytes = 128
	maxSafeAmount    = 9_007_199_254_740_991
)

type Quality struct {
	Total      int `json:"total"`
	Valid      int `json:"valid"`
	Missing    int `json:"missing"`
	Invalid    int `json:"invalid"`
	Conflict   int `json:"conflict"`
	Duplicates int `json:"duplicates"`
}

type Issue struct {
	Row    int    `json:"row"`
	Reason string `json:"reason"`
}

type Result struct {
	Transfers []Transfer `json:"transfers"`
	Quality   Quality    `json:"quality"`
	Issues    []Issue    `json:"issues"`
}

type problem uint8

const (
	missing problem = iota + 1
	invalid
	conflict
	duplicate
)

var columns = [...]string{
	"id", "from", "to", "from_client", "to_client", "amount_minor", "currency", "occurred_at", "device", "ip",
}

type record struct {
	transfer Transfer
	row      int
	problem  problem
	reason   string
}

// Parse accepts comma-separated CSV or a JSON array, keeping row problems separate from file errors.
func Parse(data []byte, format string) (Result, error) {
	data = bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))
	var rows []record
	var err error
	switch format {
	case "csv":
		rows, err = readCSV(data)
	case "json":
		rows, err = readJSON(data)
	default:
		return Result{}, errors.New("поддерживаются только форматы csv и json")
	}
	if err != nil {
		return Result{}, err
	}
	return checkReferences(rows), nil
}

func readCSV(data []byte) ([]record, error) {
	reader := csv.NewReader(bytes.NewReader(data))
	header, err := reader.Read()
	if err != nil {
		return nil, errors.New("не удалось прочитать заголовок CSV")
	}
	index := make(map[string]int, len(header))
	for i, value := range header {
		name := strings.TrimSpace(value)
		if _, exists := index[name]; name == "" || exists {
			return nil, errors.New("заголовок CSV содержит пустые или повторяющиеся имена столбцов")
		}
		index[name] = i
	}
	hasRequiredColumn := false
	for _, name := range columns[:requiredColumns] {
		if _, exists := index[name]; exists {
			hasRequiredColumn = true
			break
		}
	}
	if !hasRequiredColumn {
		return nil, errors.New("заголовок CSV не содержит обязательных столбцов")
	}
	rows := make([]record, 0)
	for {
		fields, err := reader.Read()
		if errors.Is(err, io.EOF) {
			return rows, nil
		}
		if len(rows) == MaxRows {
			return nil, limitError()
		}
		if err != nil {
			var parseError *csv.ParseError
			if !errors.As(err, &parseError) {
				return nil, errors.New("не удалось прочитать строку CSV")
			}
			reason := "некорректное форматирование CSV"
			if errors.Is(err, csv.ErrFieldCount) {
				reason = "число полей не совпадает с заголовком CSV"
			}
			rows = append(rows, record{row: parseError.StartLine, problem: invalid, reason: reason})
			continue
		}
		var values [len(columns)]string
		for i, name := range columns {
			if column, exists := index[name]; exists {
				values[i] = fields[column]
			}
		}
		line, _ := reader.FieldPos(0)
		rows = append(rows, validate(line, values, ""))
	}
}

func readJSON(data []byte) ([]record, error) {
	decoder := json.NewDecoder(bytes.NewReader(data))
	token, err := decoder.Token()
	if err != nil || token != json.Delim('[') {
		return nil, errors.New("ожидается массив JSON")
	}
	rows := make([]record, 0)
	for decoder.More() {
		if len(rows) == MaxRows {
			return nil, limitError()
		}
		row := len(rows) + 1
		var raw json.RawMessage
		if err := decoder.Decode(&raw); err != nil {
			return nil, fmt.Errorf("повреждён JSON, запись %d", row)
		}
		var fields map[string]json.RawMessage
		if err := json.Unmarshal(raw, &fields); err != nil || fields == nil {
			rows = append(rows, record{row: row, problem: invalid, reason: "ожидается объект JSON"})
			continue
		}
		var values [len(columns)]string
		var wrongType string
		for i, name := range columns {
			field := fields[name]
			if len(field) == 0 || bytes.Equal(field, []byte("null")) {
				continue
			}
			if name == "amount_minor" {
				values[i] = string(field)
				continue
			}
			var value string
			if err := json.Unmarshal(field, &value); err != nil && wrongType == "" {
				wrongType = name
			}
			values[i] = value
		}
		rows = append(rows, validate(row, values, wrongType))
	}
	if _, err := decoder.Token(); err != nil {
		return nil, errors.New("массив JSON не закрыт")
	}
	if _, err := decoder.Token(); !errors.Is(err, io.EOF) {
		return nil, errors.New("лишние данные после массива JSON")
	}
	return rows, nil
}

func limitError() error {
	return fmt.Errorf("в файле больше %d записей", MaxRows)
}

func validate(row int, v [len(columns)]string, wrongType string) record {
	if wrongType != "" {
		return record{row: row, problem: invalid, reason: "ожидается строка в поле " + wrongType}
	}
	for _, i := range []int{0, 1, 2, 3, 4, 8} {
		if !utf8.ValidString(v[i]) || strings.ContainsFunc(v[i], unicode.IsControl) {
			return record{row: row, problem: invalid, reason: "недопустимые символы в поле " + columns[i]}
		}
	}
	for i := range v {
		v[i] = strings.TrimSpace(v[i])
	}
	for i, name := range columns[:requiredColumns] {
		if v[i] == "" {
			return record{row: row, problem: missing, reason: "отсутствует обязательное поле " + name}
		}
	}
	id, from, to, fromClient, toClient := v[0], v[1], v[2], v[3], v[4]
	if !validID(id) {
		return record{row: row, problem: invalid, reason: "id должен содержать не более 96 байт: латинские буквы, цифры, точку, дефис или подчёркивание. Значения . и .. запрещены"}
	}
	for _, i := range []int{1, 2, 3, 4, 8} {
		if len(v[i]) > maxIdentityBytes {
			return record{row: row, problem: invalid, reason: "длина поля " + columns[i] + " превышает 128 байт"}
		}
	}
	amount, err := strconv.ParseInt(v[5], 10, 64)
	if err != nil || amount <= 0 {
		return record{row: row, problem: invalid, reason: "amount_minor должен быть положительным целым числом"}
	}
	if amount > maxSafeAmount {
		return record{row: row, problem: invalid, reason: "amount_minor превышает точный диапазон целых чисел: 9007199254740991"}
	}
	code := v[6]
	if _, err := currency.ParseISO(code); err != nil || code != strings.ToUpper(code) || code == "XXX" || code == "XTS" {
		return record{row: row, problem: invalid, reason: "currency должен содержать код валюты ISO 4217"}
	}
	occurredAt, err := time.Parse(time.RFC3339Nano, v[7])
	if err != nil || occurredAt.IsZero() {
		return record{row: row, problem: invalid, reason: "occurred_at должен содержать дату и время RFC 3339 с часовым поясом"}
	}
	ip := v[9]
	if ip != "" {
		address, err := netip.ParseAddr(ip)
		if err != nil || address.Zone() != "" {
			return record{row: row, problem: invalid, reason: "ip должен содержать IPv4 или IPv6"}
		}
		ip = address.Unmap().String()
	}
	if from == to {
		return record{row: row, problem: conflict, reason: "счета отправителя и получателя совпадают"}
	}
	return record{row: row, transfer: Transfer{
		ID: id, From: from, To: to, FromClient: fromClient, ToClient: toClient,
		AmountMinor: amount, Currency: code, OccurredAt: occurredAt.UTC(), Device: v[8], IP: ip,
	}}
}

func validID(id string) bool {
	if len(id) == 0 || len(id) > maxIDBytes || id == "." || id == ".." {
		return false
	}
	for _, c := range id {
		switch {
		case c >= 'A' && c <= 'Z', c >= 'a' && c <= 'z', c >= '0' && c <= '9', c == '.', c == '-', c == '_':
		default:
			return false
		}
	}
	return true
}

func checkReferences(rows []record) Result {
	result := Result{Transfers: []Transfer{}, Issues: []Issue{}, Quality: Quality{Total: len(rows)}}
	seen := map[string]bool{}
	owners := map[string]string{}
	ambiguous := map[string]bool{}
	register := func(account, owner string) {
		if previous, found := owners[account]; found && previous != owner {
			ambiguous[account] = true
		}
		owners[account] = owner
	}
	for i := range rows {
		r := &rows[i]
		if r.problem != 0 {
			continue
		}
		t := r.transfer
		if seen[t.ID] {
			r.problem, r.reason = duplicate, "повтор идентификатора операции"
			continue
		}
		seen[t.ID] = true
		register(t.From, t.FromClient)
		register(t.To, t.ToClient)
	}
	for _, r := range rows {
		t := r.transfer
		if r.problem == 0 && (ambiguous[t.From] || ambiguous[t.To]) {
			r.problem, r.reason = conflict, "для счёта указаны разные владельцы"
		}
		switch r.problem {
		case missing:
			result.Quality.Missing++
		case invalid:
			result.Quality.Invalid++
		case conflict:
			result.Quality.Conflict++
		case duplicate:
			result.Quality.Duplicates++
		default:
			result.Quality.Valid++
			result.Transfers = append(result.Transfers, t)
			continue
		}
		if len(result.Issues) < maxIssues {
			result.Issues = append(result.Issues, Issue{Row: r.row, Reason: r.reason})
		}
	}
	return result
}

// CSV writes transfers using the same column names as JSON.
func CSV(rows []Transfer) ([]byte, error) {
	var out bytes.Buffer
	writer := csv.NewWriter(&out)
	if err := writer.Write(columns[:]); err != nil {
		return nil, err
	}
	for _, t := range rows {
		if err := writer.Write([]string{
			t.ID, t.From, t.To, t.FromClient, t.ToClient, strconv.FormatInt(t.AmountMinor, 10),
			t.Currency, t.OccurredAt.Format(time.RFC3339Nano), t.Device, t.IP,
		}); err != nil {
			return nil, err
		}
	}
	writer.Flush()
	return out.Bytes(), writer.Error()
}
