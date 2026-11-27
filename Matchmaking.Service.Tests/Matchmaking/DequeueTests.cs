namespace Matchmaking.Service.Tests.Matchmaking;

public class DequeueTests : MatchmakingQueueTestBase
{
    [Test]
    public void Dequeue_RemovesPlayer()
    {
        var a = Enqueue(1200);
        Enqueue(1210);

        Assert.That(Queue.Dequeue(a.PlayerId), Is.True);
        Assert.That(Queue.TakeMatches(), Is.Empty);
    }

    [Test]
    public void Dequeue_UnknownPlayer_ReturnsFalse()
    {
        Assert.That(Queue.Dequeue(Guid.NewGuid()), Is.False);
    }
}
