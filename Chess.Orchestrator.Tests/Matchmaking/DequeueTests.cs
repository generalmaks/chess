namespace Chess.Orchestrator.Tests.Matchmaking;

public class DequeueTests : MatchmakingQueueTestBase
{
    [Fact]
    public void Dequeue_RemovesPlayer()
    {
        var a = Enqueue(1200);
        Enqueue(1210);

        Assert.True(Queue.Dequeue(a.PlayerId));
        Assert.False(Queue.Contains(a.PlayerId));
        Assert.Empty(Queue.TakeMatches());
    }

    [Fact]
    public void Dequeue_UnknownPlayer_ReturnsFalse()
    {
        Assert.False(Queue.Dequeue(Guid.NewGuid()));
    }

    [Fact]
    public void Dequeue_MatchingConnection_RemovesPlayer()
    {
        var entry = Enqueue(1200, connectionId: "tab");

        Assert.True(Queue.Dequeue(entry.PlayerId, "tab"));
        Assert.False(Queue.Contains(entry.PlayerId));
    }

    [Fact]
    public void Dequeue_DifferentConnection_KeepsPlayer()
    {
        var entry = Enqueue(1200, connectionId: "current-tab");

        Assert.False(Queue.Dequeue(entry.PlayerId, "closed-tab"));
        Assert.True(Queue.Contains(entry.PlayerId));
    }
}
