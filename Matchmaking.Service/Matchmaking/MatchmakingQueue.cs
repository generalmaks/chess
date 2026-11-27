namespace Matchmaking.Service.Matchmaking;

public class MatchmakingQueue(TimeProvider time)
{
    private const int BaseAllowedGap = 50;
    private const int AllowedGapGrowthPerSecond = 10;
    private const int MaxAllowedGap = 400;

    private readonly Lock _lock = new();

    private readonly Dictionary<Guid, PlayerQueueEntry> _entries = new();

    public void Enqueue(PlayerQueueEntry playerQueueEntry)
    {
        lock (_lock)
        {
            _entries[playerQueueEntry.PlayerId] = playerQueueEntry;
        }
    }

    public bool Dequeue(Guid playerId)
    {
        lock (_lock)
        {
            return _entries.Remove(playerId);
        }
    }

    public List<(PlayerQueueEntry A, PlayerQueueEntry B)> TakeMatches()
    {
        var now = time.GetUtcNow().UtcDateTime;
        var result = new List<(PlayerQueueEntry, PlayerQueueEntry)>();
        lock (_lock)
        {
            var buckets = _entries.Values.GroupBy(e => e.TimeControl).ToList();
            foreach (var bucket in buckets)
            {
                var sorted = bucket.OrderBy(e => e.Elo).ToList();
                var candidates = Enumerable.Range(0, sorted.Count - 1)
                    .Select(i => (A: sorted[i], B: sorted[i + 1]))
                    .OrderBy(p => p.B.Elo - p.A.Elo);

                var used = new HashSet<Guid>();
                foreach (var (a, b) in candidates)
                {
                    if (used.Contains(a.PlayerId) || used.Contains(b.PlayerId)) continue;

                    var gap = b.Elo - a.Elo;
                    if (gap > AllowedGap(a, now) || gap > AllowedGap(b, now)) continue;

                    used.Add(a.PlayerId);
                    used.Add(b.PlayerId);
                    _entries.Remove(a.PlayerId);
                    _entries.Remove(b.PlayerId);
                    result.Add((a, b));
                }
            }
        }
        return result;
    }

    private static int AllowedGap(PlayerQueueEntry e, DateTime now)
    {
        var waitedSeconds = Math.Max(0, (now - e.JoinedAtUtc).TotalSeconds);
        return (int)Math.Min(BaseAllowedGap + AllowedGapGrowthPerSecond * waitedSeconds, MaxAllowedGap);
    }
}
