namespace Chess.Orchestrator.Tests.Matchmaking;

public class EnqueueTests : MatchmakingQueueTestBase
{
    [Fact]
    public void Enqueue_AddsPlayer()
    {
        var entry = Enqueue(1200);

        Assert.True(Queue.Contains(entry.PlayerId));
    }

    [Fact]
    public void Enqueue_SamePlayerTwice_KeepsOneEntry()
    {
        var first = Enqueue(1200);
        Queue.Enqueue(first with { ConnectionId = "other-tab" });

        Assert.Empty(Queue.TakeMatches());
    }

    [Fact]
    public void Enqueue_SamePlayerTwice_LatestConnectionWins()
    {
        var first = Enqueue(1200, connectionId: "old-tab");
        Queue.Enqueue(first with { ConnectionId = "new-tab" });

        Assert.False(Queue.Dequeue(first.PlayerId, "old-tab"));
        Assert.True(Queue.Dequeue(first.PlayerId, "new-tab"));
    }
}
