namespace Matchmaking.Service.Matchmaking;

public class MatchmakingQueue(TimeProvider time)
{
    private readonly Lock _lock = new();

    private readonly Dictionary<Guid, PlayerQueueEntry> _entries = new();

    public void Enqueue(PlayerQueueEntry playerQueueEntry)
    {
        lock (_lock)
        {
            _entries[playerQueueEntry.PlayerId] = playerQueueEntry;
        }
    }
    public void Dequeue(Guid playerId)
    {
        lock (_lock)
        {
            _entries.TryRemove(playerId, out _);
        }
    }

    public List<(PlayerQueueEntry A, PlayerQueueEntry B)> TakeMatches()
    {
        var now = time.GetUtcNow().UtcDateTime;
        var result = new List<(PlayerQueueEntry, PlayerQueueEntry)>();
        lock (_lock)
        {
            foreach (var timeBucket in _entries.Values.GroupBy(e => e.Elo))
            {
                var sorted = timeBucket.OrderBy(e => e.Elo).ToList();
                var candidates = Enumerable.Range(0, sorted.Count - 1)
                    .Select(i => (A: sorted[i], B: sorted[i + 1]))
                    .OrderBy(p => Math.Abs(p.B.Elo - p.A.Elo));

                var used = new HashSet<Guid>();
                foreach (var (a, b) in candidates)
                {
                    if (used.Contains(a.PlayerId) || used.Contains(b.PlayerId)) continue;
                    var gap = b.Elo - a.Elo;
                    if (gap > AllowedGap(a, now) || gap > AllowedGap(b, now)) continue;
                    used.Add(a.PlayerId); used.Add(b.PlayerId);
                    _entries.TryRemove(a.PlayerId, out _); _entries.TryRemove(b.PlayerId, out _);
                    result.Add((a, b));
                }
            }
        }
        return result;
    }
    
    private static int AllowedGap(PlayerQueueEntry e, DateTime now) =>
        Math.Min(50 + 10 * (int)(now - e.JoinedAtUtc).TotalSeconds, 400);
}