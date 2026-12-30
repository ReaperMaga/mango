package live

import (
	"cmp"
	"encoding/json"
	"slices"
	"sync"
	"time"
)

// MaxPresent is how many windows are listed in one space at most. More are not, and work as usual.
const MaxPresent = 1000

// At is what someone has open: a collection, or one item in it.
type At struct {
	CollectionID string `json:"collectionId"`
	ItemID       string `json:"itemId,omitempty"`
}

// Present is one window as the others are told of it.
type Present struct {
	Client string `json:"client"`
	Person string `json:"person"`
	At     *At    `json:"at"`
	Since  int64  `json:"since"`
}

// who is a window's key. The person is part of it, so nobody can touch someone else's by naming its client id.
type who struct{ person, client string }

// Window is one open stream that named its client.
type Window struct {
	// Changed holds one signal while there is a list this stream was not told of. It never fills up or drops a
	// stream, as Sub's channel does: only the latest list counts, and List has it.
	Changed chan struct{}

	space  string
	is     Present
	seen   time.Time // the last sign of life
	quiet  *time.Timer
	listed bool
}

type room struct {
	windows map[who]*Window
	// streams also has those whose place a reconnect took: they are told until they end.
	streams map[*Window]struct{}
	listed  int
	list    json.RawMessage // what List answers, nil until someone asks after a change
}

// Presence is who has the planner open, and where. It is only in memory: a restart begins with nobody, and
// the streams that come back fill it.
type Presence struct {
	// Quiet is how long a window stays listed without a sign of life.
	Quiet time.Duration

	mu    sync.Mutex
	rooms map[string]*room
}

func NewPresence() *Presence {
	return &Presence{Quiet: 75 * time.Second, rooms: map[string]*room{}}
}

// Join lists a stream that opened, in place of an older one of the same person and client.
func (p *Presence) Join(space, person, client string) *Window {
	p.mu.Lock()
	defer p.mu.Unlock()
	r := p.rooms[space]
	if r == nil {
		r = &room{windows: map[who]*Window{}, streams: map[*Window]struct{}{}}
		p.rooms[space] = r
	}
	now := time.Now()
	w := &Window{
		Changed: make(chan struct{}, 1),
		space:   space,
		is:      Present{Client: client, Person: person, Since: now.UnixMilli()},
		seen:    now,
	}
	w.quiet = time.AfterFunc(p.Quiet, func() { p.hush(w) })
	key := who{person, client}
	if old := r.windows[key]; old != nil {
		old.quiet.Stop()
		r.unlist(old)
	}
	r.windows[key] = w
	r.streams[w] = struct{}{}
	r.show(w)
	return w
}

// Leave takes a stream that ended off the list, unless a newer one has its place.
func (p *Presence) Leave(w *Window) {
	p.mu.Lock()
	defer p.mu.Unlock()
	w.quiet.Stop()
	r := p.rooms[w.space]
	delete(r.streams, w)
	if key := (who{w.is.Person, w.is.Client}); r.windows[key] == w {
		delete(r.windows, key)
		r.unlist(w)
	}
	if len(r.streams) == 0 {
		delete(p.rooms, w.space)
	}
}

// Move says where a window is, and that it is alive. Without an open stream it does nothing.
func (p *Presence) Move(space, person, client string, at *At) {
	p.mu.Lock()
	defer p.mu.Unlock()
	r := p.rooms[space]
	if r == nil {
		return
	}
	w := r.windows[who{person, client}]
	if w == nil {
		return
	}
	w.seen = time.Now()
	w.quiet.Reset(p.Quiet)
	if (at == nil) != (w.is.At == nil) || at != nil && *at != *w.is.At {
		w.is.At = at
		if w.listed {
			r.changed()
		}
	}
	r.show(w)
}

// hush takes a window off the list that gave no sign of life. It has a timer of its own because its stream
// may be stuck in a write to that very window.
func (p *Presence) hush(w *Window) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if r := p.rooms[w.space]; r != nil && time.Since(w.seen) >= p.Quiet {
		r.unlist(w)
	}
}

// List is the presence event's data: everyone listed in the window's space, always in the same order.
func (p *Presence) List(w *Window) json.RawMessage {
	p.mu.Lock()
	defer p.mu.Unlock()
	r := p.rooms[w.space]
	if r.list == nil {
		present := make([]Present, 0, r.listed)
		for _, w := range r.windows {
			if w.listed {
				present = append(present, w.is)
			}
		}
		slices.SortFunc(present, func(a, b Present) int {
			return cmp.Or(cmp.Compare(a.Person, b.Person), cmp.Compare(a.Since, b.Since), cmp.Compare(a.Client, b.Client))
		})
		r.list, _ = json.Marshal(map[string]any{"present": present})
	}
	return r.list
}

func (r *room) show(w *Window) {
	if !w.listed && r.listed < MaxPresent {
		w.listed = true
		r.listed++
		r.changed()
	}
}

func (r *room) unlist(w *Window) {
	if w.listed {
		w.listed = false
		r.listed--
		r.changed()
	}
}

func (r *room) changed() {
	r.list = nil
	for w := range r.streams {
		select {
		case w.Changed <- struct{}{}:
		default: // it has yet to look, and will find this too
		}
	}
}
