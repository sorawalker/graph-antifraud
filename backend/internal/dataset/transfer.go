// Package dataset describes synthetic bank transfers and their input formats.
package dataset

import "time"

type Transfer struct {
	ID          string    `json:"id"`
	From        string    `json:"from"`
	To          string    `json:"to"`
	FromClient  string    `json:"from_client"`
	ToClient    string    `json:"to_client"`
	AmountMinor int64     `json:"amount_minor"`
	Currency    string    `json:"currency"`
	OccurredAt  time.Time `json:"occurred_at"`
	Device      string    `json:"device"`
	IP          string    `json:"ip"`
}
