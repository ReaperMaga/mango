package live

import (
	"strconv"
	"strings"
	"testing"
)

func TestSlowSubscriberIsDropped(t *testing.T) {
	b := New()
	slow, other := b.Subscribe("team"), b.Subscribe("other")
	for i := 1; i <= Buffer+1; i++ {
		b.Publish("team", Event{Seq: int64(i)}) // never blocks
	}
	select {
	case <-slow.Dropped:
	default:
		t.Fatal("not dropped")
	}
	if len(slow.C) != Buffer || len(other.C) != 0 {
		t.Fatalf("buffered %d, other %d", len(slow.C), len(other.C))
	}
	b.Publish("team", Event{Seq: 999}) // a dropped subscriber gets nothing more
	if len(slow.C) != Buffer {
		t.Fatal("published to a dropped subscriber")
	}
	b.Unsubscribe(slow) // harmless after a drop
	b.Close()
	b.Close()
	<-b.Done()
}

func TestOnlySoManyArePresent(t *testing.T) {
	p := NewPresence()
	windows := make([]*Window, MaxPresent)
	for i := range windows {
		windows[i] = p.Join("team", "per_a", "w"+strconv.Itoa(i))
	}
	late := p.Join("team", "per_a", "late")
	other := p.Join("other", "per_a", "w0")
	count := func(w *Window) int { return strings.Count(string(p.List(w)), `"client"`) }
	if count(late) != MaxPresent || strings.Contains(string(p.List(late)), "late") || count(other) != 1 {
		t.Fatalf("listed %d, other %d", count(late), count(other))
	}
	// Once there is room again, its next sign of life lists it.
	p.Leave(windows[0])
	p.Move("team", "per_a", "late", nil)
	if count(late) != MaxPresent || !strings.Contains(string(p.List(late)), "late") {
		t.Fatalf("listed %d after one left", count(late))
	}
	for _, w := range append(windows[1:], late, other) {
		p.Leave(w)
	}
	if len(p.rooms) != 0 {
		t.Fatal("empty rooms stay")
	}
}

func TestPresentInOneOrder(t *testing.T) {
	p := NewPresence()
	var w *Window
	for _, who := range [][2]string{{"per_b", "w1"}, {"per_a", "w3"}, {"per_a", "w2"}, {"per_a", "w1"}} {
		w = p.Join("team", who[0], who[1])
	}
	for of, since := range map[[2]string]int64{{"per_b", "w1"}: 1, {"per_a", "w3"}: 5, {"per_a", "w2"}: 9, {"per_a", "w1"}: 9} {
		p.rooms["team"].windows[who{of[0], of[1]}].is.Since = since
	}
	p.Move("team", "per_a", "w3", &At{CollectionID: "c1"})
	want := `{"present":[{"client":"w3","person":"per_a","at":{"collectionId":"c1"},"since":5},{"client":"w1","person":"per_a","at":null,"since":9},` +
		`{"client":"w2","person":"per_a","at":null,"since":9},{"client":"w1","person":"per_b","at":null,"since":1}]}`
	if got := string(p.List(w)); got != want {
		t.Errorf("%s", got)
	}
}
