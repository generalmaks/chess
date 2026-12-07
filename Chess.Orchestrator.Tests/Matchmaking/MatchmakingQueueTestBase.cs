using Chess.Model.Chess.Game;
using Chess.Orchestrator.Matchmaking;
using Chess.Orchestrator.Tests.Support;

namespace Chess.Orchestrator.Tests.Matchmaking;

public abstract class MatchmakingQueueTestBase
{
    protected static readonly TimeControl Blitz = TimeControl.Create(TimeSpan.FromMinutes(3), TimeSpan.FromSeconds(2));
    protected static readonly TimeControl Rapid = TimeControl.Create(TimeSpan.FromMinutes(15), TimeSpan.FromSeconds(10));

    // xUnit creates a new instance per test, so every test gets a fresh clock and queue.
    private protected ManualTimeProvider Time { get; } = new(DateTimeOffset.UnixEpoch);
    protected MatchmakingQueue Queue { get; }

    protected MatchmakingQueueTestBase()
    {
        Queue = new MatchmakingQueue(Time);
    }

    protected PlayerQueueEntry Enqueue(int elo, TimeControl? timeControl = null, string? connectionId = null)
    {
        var entry = new PlayerQueueEntry(Guid.NewGuid(), connectionId ?? $"conn-{Guid.NewGuid()}", elo, timeControl ?? Blitz, Time.GetUtcNow().UtcDateTime);
        Queue.Enqueue(entry);
        return entry;
    }
}
