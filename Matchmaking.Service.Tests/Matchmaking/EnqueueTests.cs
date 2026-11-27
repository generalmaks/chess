namespace Matchmaking.Service.Tests.Matchmaking;

public class EnqueueTests : MatchmakingQueueTestBase
{
    [Test]
    public void Enqueue_SamePlayerTwice_KeepsOneEntry()
    {
        var first = Enqueue(1200);
        Queue.Enqueue(first with { ConnectionId = "other-tab" });

        Assert.That(Queue.TakeMatches(), Is.Empty);
    }
}
