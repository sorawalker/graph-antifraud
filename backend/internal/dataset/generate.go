package dataset

import (
	"fmt"
	"math/rand/v2"
	"time"
)

const MaxGroups = 120

type Case struct {
	Rule string   `json:"rule"`
	IDs  []string `json:"ids"`
}

type experiment struct {
	random      *rand.Rand
	rows        []Transfer
	truth       []Case
	nextAccount int
}

func (e *experiment) account() string {
	e.nextAccount++
	return fmt.Sprintf("a%06d", e.nextAccount)
}

func (e *experiment) add(from, to string, amount int64, code string, at time.Time) int {
	i := len(e.rows)
	e.rows = append(e.rows, Transfer{
		ID: fmt.Sprintf("op%06d", i+1), From: from, To: to,
		FromClient: "c" + from[1:], ToClient: "c" + to[1:],
		AmountMinor: amount, Currency: code, OccurredAt: at,
		Device: fmt.Sprintf("d%06d", i+1), IP: fmt.Sprintf("2001:db8::%x", i+1),
	})
	return i
}

func (e *experiment) label(rule string, start int) {
	ids := make([]string, 0, len(e.rows)-start)
	for _, transfer := range e.rows[start:] {
		ids = append(ids, transfer.ID)
	}
	e.truth = append(e.truth, Case{Rule: rule, IDs: ids})
}

func (e *experiment) path(rule string, n int, start time.Time, code string, labelled, missed bool) {
	index := len(e.rows)
	first := e.account()
	from := first
	amount := 12000 + e.random.Int64N(160000)
	interval := 8 * time.Minute
	if rule == "cycle" && missed {
		interval = 40 * time.Minute
	}
	for i := range n {
		to := first
		if rule != "cycle" || i < n-1 {
			to = e.account()
		}
		e.add(from, to, amount, code, start.Add(time.Duration(i)*interval))
		from = to
		switch {
		case rule == "cycle", missed:
			amount += amount / 4
		case rule == "transit":
			amount -= amount / 50
		}
	}
	if labelled {
		e.label(rule, index)
	}
}

func (e *experiment) shared(start time.Time, code string, byIP, labelled bool, interval time.Duration) {
	index := len(e.rows)
	commonReceiver := e.account()
	for i := range 3 {
		to := commonReceiver
		if !byIP {
			to = e.account()
		}
		amount := 7000 + e.random.Int64N(250000)
		position := e.add(e.account(), to, amount, code, start.Add(time.Duration(i)*interval))
		if byIP {
			e.rows[position].IP = e.rows[index].IP
		} else {
			e.rows[position].Device = e.rows[index].Device
		}
	}
	if labelled {
		e.label("shared", index)
	}
}

// Generate creates paired experiments with fixed ground truth for a seed and group count.
func Generate(seed int64, groups int, dirty bool) ([]Transfer, []Case) {
	e := experiment{
		random: rand.New(rand.NewPCG(uint64(seed), 1)),
		rows:   []Transfer{},
		truth:  []Case{},
	}
	start := time.Date(2025, time.January, 15, 9, 0, 0, 0, time.UTC)
	currencies := []string{"RUB", "RUB", "RUB", "USD", "EUR"}
	var duplicates []Transfer
	for group := range groups {
		at := start.AddDate(0, 0, group)
		code := currencies[e.random.IntN(len(currencies))]
		cycle, transit := len(e.rows), 3+e.random.IntN(3)
		e.path("cycle", 3+e.random.IntN(3), at, code, true, false)
		firstTransit := len(e.rows)
		e.path("transit", transit, at.Add(75*time.Minute), code, true, false)
		e.shared(at.Add(150*time.Minute), code, group%2 == 0, true, 12*time.Minute)

		// Payments to merchants, with recurring customers and no onward movement.
		background := len(e.rows)
		merchant := e.account()
		for range 6 {
			customer := e.account()
			for range 2 {
				minute := e.random.IntN(8 * 60)
				e.add(customer, merchant, 1500+e.random.Int64N(280000), code, at.Add(time.Duration(minute)*time.Minute))
			}
		}

		if group%8 == 0 {
			e.path("cycle", 3, at, code, false, false)      // Legitimate returning settlement.
			e.path("transit", 3, at, code, false, false)    // Legitimate routed payment.
			e.shared(at, code, false, false, 8*time.Minute) // Legitimate shared workstation.
			e.path("cycle", 3, at, code, true, true)        // Settlement stretches past the detector window.
			e.path("transit", 3, at, code, true, true)      // Fee/change exceeds detector threshold.
			e.shared(at, code, false, true, 40*time.Minute) // Seen outside the detector window.
			near := len(e.rows)
			e.shared(at, code, false, false, 10*time.Minute)
			e.rows[near+2].Device = fmt.Sprintf("alt%06d", near+2) // Ordinary traffic from two devices.
			if dirty {
				e.rows[near+2].Device = e.rows[near].Device
			}
		}
		if dirty && group%4 == 0 {
			e.rows[cycle].FromClient = ""
			e.rows[firstTransit+(transit-1)/2].AmountMinor = -1
			e.rows[background+2].Currency = "???"
			e.rows[background+4].OccurredAt = time.Time{}
			e.rows[background+4].IP = "unknown"
			e.rows[background+6].FromClient = e.rows[background+8].FromClient
			duplicates = append(duplicates, e.rows[background])
		}
	}
	e.rows = append(e.rows, duplicates...)
	e.random.Shuffle(len(e.rows), func(i, j int) {
		e.rows[i], e.rows[j] = e.rows[j], e.rows[i]
	})
	return e.rows, e.truth
}
