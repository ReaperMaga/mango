package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"time"

	"github.com/ReaperMaga/mango/plugins/planner/server/internal/live"
	"github.com/ReaperMaga/mango/plugins/planner/server/internal/store"
)

type stream struct {
	w  http.ResponseWriter
	rc *http.ResponseController
	// limit is how long one piece may take: a reader that takes nothing for longer is gone or frozen.
	limit time.Duration
}

// pieceBytes keeps the limit about readers that stopped, not about slow lines with much to read.
const pieceBytes = 64 << 10

func (st stream) send(event string, v any) error {
	var b bytes.Buffer
	b.WriteString("event: " + event + "\ndata: ")
	e := json.NewEncoder(&b) // one line: Encode ends it with "\n"
	e.SetEscapeHTML(false)
	if err := e.Encode(v); err != nil {
		return err
	}
	b.WriteString("\n")
	return st.flush(b.Bytes())
}

func (st stream) flush(b []byte) error {
	for piece := range slices.Chunk(b, pieceBytes) {
		_ = st.rc.SetWriteDeadline(time.Now().Add(st.limit))
		if _, err := st.w.Write(piece); err != nil {
			return err
		}
		if err := st.rc.Flush(); err != nil {
			return err
		}
	}
	// Lifted: over HTTP/2 a limit that passes ends the stream even when nothing is being written.
	_ = st.rc.SetWriteDeadline(time.Time{})
	return nil
}

// peopleKey says who the space's people are, to tell when that changed; "" when it cannot be read.
func (s *Server) peopleKey(ctx context.Context, space string) string {
	list, err := s.Store.People(ctx, space)
	if err != nil {
		return ""
	}
	b, _ := json.Marshal(list)
	return string(b)
}

// parseClient reads the random id a client gives each of its windows; "" when it named none.
func parseClient(r *http.Request) (string, error) {
	q := r.URL.Query()
	client := q.Get("client")
	if q.Has("client") && !store.ValidName(client, maxClientLen) {
		return "", errors.New(clientRule)
	}
	return client, nil
}

const (
	maxClientLen = 64
	clientRule   = "client must be 1 to 64 characters of A-Z a-z 0-9 _ -."
)

// presence is POST /v1/presence: where one window of the token's person is, and that it is alive.
func (s *Server) presence(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	var body struct {
		Client string          `json:"client"`
		At     json.RawMessage `json:"at"` // raw, to tell null (nowhere) from left out (a mistake)
	}
	refuse := func(message string) { writeError(w, http.StatusBadRequest, "invalid", message) }
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSmallBody))
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		writeError(w, http.StatusRequestEntityTooLarge, "too_large", fmt.Sprintf("A request body is at most %d bytes.", maxSmallBody))
		return
	}
	var at *struct {
		CollectionID string  `json:"collectionId"`
		ItemID       *string `json:"itemId"`
	}
	if err != nil || json.Unmarshal(raw, &body) != nil || body.At == nil || json.Unmarshal(body.At, &at) != nil {
		refuse("Send where you are: {\"client\": \"…\", \"at\": {\"collectionId\": \"…\", \"itemId\": \"…\"}}, or null for at.")
		return
	}
	if !store.ValidName(body.Client, maxClientLen) {
		refuse(clientRule)
		return
	}
	var place *live.At
	if at != nil {
		place = &live.At{CollectionID: at.CollectionID}
		if at.ItemID != nil {
			place.ItemID = *at.ItemID
		}
		if !store.ValidName(at.CollectionID, store.MaxNameLen) || at.ItemID != nil && !store.ValidName(place.ItemID, store.MaxNameLen) {
			refuse("collectionId and itemId must be 1 to 128 characters of A-Z a-z 0-9 _ -.")
			return
		}
	}
	s.Presence.Move(p.SpaceID, p.PersonID, body.Client, place)
	writeJSON(w, http.StatusOK, struct{}{})
}

type seqBody struct {
	Seq int64 `json:"seq"`
}

// events is GET /v1/events: hello, then what changes?since=N would answer, then every write as it is
// committed. It subscribes before reading anything, and skips live writes it already sent, so nothing is
// missed or sent twice between the backlog and the live writes. A stream that names its client is also told who
// is here, and is listed itself.
func (s *Server) events(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	since, hasSince, err := parseSince(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	client, err := parseClient(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid", err.Error())
		return
	}
	ctx := r.Context()
	sub := s.Broker.Subscribe(p.SpaceID)
	defer func() { s.Broker.Unsubscribe(sub) }()
	seq, err := s.Store.Seq(ctx, p.SpaceID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	// The people as last told, to tell a change made from the command line (another process) at the next ping.
	// Read before hello, or a change right after it would be taken for known.
	people := s.peopleKey(ctx, p.SpaceID)

	// The stream lasts: the server's read and write timeouts are for ordinary requests.
	rc := http.NewResponseController(w)
	_ = rc.SetReadDeadline(time.Time{})
	_ = rc.SetWriteDeadline(time.Time{})
	// What net/http writes to close the answer may meet a frozen reader too.
	defer func() { _ = rc.SetWriteDeadline(time.Now().Add(s.WriteLimit)) }()
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	st := stream{w, rc, s.WriteLimit}
	if st.send("hello", s.helloOf(p, seq)) != nil {
		return
	}

	// Who is here, for a stream that named its client. After each list it was told, the stream rests before it
	// looks again: what changes meanwhile leaves one signal in window.Changed. A nil channel is never ready.
	var (
		window *live.Window
		told   json.RawMessage
		rested <-chan time.Time
		moved  <-chan struct{}
	)
	if client != "" && p.PersonID != "" {
		window = s.Presence.Join(p.SpaceID, p.PersonID, client)
		defer s.Presence.Leave(window)
		told = s.Presence.List(window)
		if st.send("presence", told) != nil {
			return
		}
		rested = time.After(s.PresenceEvery)
	}

	last := seq
	for hasSince {
		ch, err := s.Store.Changes(ctx, p.SpaceID, since, store.ChangesLimit)
		if err != nil {
			if ctx.Err() == nil {
				s.Log.Error("event stream", "space", p.SpaceID, "err", err)
			}
			return
		}
		if ch.Resync {
			last = ch.Seq
			if st.send("resync", seqBody{ch.Seq}) != nil {
				return
			}
			break
		}
		if len(ch.Docs) > 0 && st.send("docs", live.Event{Seq: ch.Seq, Docs: ch.Docs}) != nil {
			return
		}
		since = ch.Seq
		if !ch.More {
			last = ch.Seq
			break
		}
	}

	token := bearer(r)
	ping := time.NewTicker(s.PingEvery)
	defer ping.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-s.Broker.Done():
			return
		case ev := <-sub.C:
			if ev.People {
				people = s.peopleKey(ctx, p.SpaceID)
				if st.send("people", struct{}{}) != nil {
					return
				}
				continue
			}
			if ev.Seq <= last {
				continue
			}
			last = ev.Seq
			if st.send("docs", ev) != nil {
				return
			}
		case <-sub.Dropped:
			// Too far behind to be told write by write: follow again from now, and say so.
			sub = s.Broker.Subscribe(p.SpaceID)
			if last, err = s.Store.Seq(ctx, p.SpaceID); err != nil {
				return
			}
			if st.send("resync", seqBody{last}) != nil {
				return
			}
		case <-rested:
			rested, moved = nil, window.Changed
		case <-moved:
			list := s.Presence.List(window)
			if bytes.Equal(list, told) {
				continue // changed and changed back
			}
			told = list
			if st.send("presence", list) != nil {
				return
			}
			rested, moved = time.After(s.PresenceEvery), nil
		case <-ping.C:
			// A token revoked (or a space removed) since the stream began ends it.
			if _, err := s.Store.Authenticate(ctx, token); errors.Is(err, store.ErrNotFound) {
				return
			}
			if now := s.peopleKey(ctx, p.SpaceID); now != people {
				people = now
				if st.send("people", struct{}{}) != nil {
					return
				}
			}
			if st.flush([]byte(": ping\n\n")) != nil {
				return
			}
		}
	}
}
