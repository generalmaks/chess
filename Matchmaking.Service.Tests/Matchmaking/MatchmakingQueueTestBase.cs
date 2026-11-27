using Chess.Model.Chess.Game;
using Matchmaking.Service.Matchmaking;
using Matchmaking.Service.Tests.Support;

namespace Matchmaking.Service.Tests.Matchmaking;

public abstract class MatchmakingQueueTestBase
{
    protected static readonly TimeControl Blitz = new(TimeSpan.FromMinutes(3), TimeSpan.FromSeconds(2));
    protected static readonly TimeControl Rapid = new(TimeSpan.FromMinutes(15), TimeSpan.FromSeconds(10));

    private protected ManualTimeProvider Time = null!;
    protected MatchmakingQueue Queue = null!;

    [SetUp]
    public void SetUpQueue()
    {
        Time = new ManualTimeProvider(DateTimeOffset.UnixEpoch);
        Queue = new MatchmakingQueue(Time);
    }

    protected PlayerQueueEntry Enqueue(int elo, TimeControl? timeControl = null)
    {
        var entry = new PlayerQueueEntry(Guid.NewGuid(), $"conn-{Guid.NewGuid()}", elo, timeControl ?? Blitz, Time.GetUtcNow().UtcDateTime);
        Queue.Enqueue(entry);
        return entry;
    }
}
