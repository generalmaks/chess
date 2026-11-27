namespace Matchmaking.Service.Tests.Matchmaking;

public class TakeMatchesTests : MatchmakingQueueTestBase
{
    [Test]
    public void TakeMatches_EmptyQueue_ReturnsNothing()
    {
        Assert.That(Queue.TakeMatches(), Is.Empty);
    }

    [Test]
    public void TakeMatches_SinglePlayer_ReturnsNothing()
    {
        Enqueue(1200);

        Assert.That(Queue.TakeMatches(), Is.Empty);
    }

    [Test]
    public void TakeMatches_TwoCloseRatedPlayers_MatchesAndRemovesThem()
    {
        var a = Enqueue(1200);
        var b = Enqueue(1230);

        var matches = Queue.TakeMatches();

        Assert.That(matches, Has.Count.EqualTo(1));
        Assert.That(new[] { matches[0].A, matches[0].B }, Is.EquivalentTo(new[] { a, b }));
        Assert.That(Queue.TakeMatches(), Is.Empty);
    }

    [Test]
    public void TakeMatches_DifferentTimeControls_DoNotMatch()
    {
        Enqueue(1200, Blitz);
        Enqueue(1200, Rapid);

        Assert.That(Queue.TakeMatches(), Is.Empty);
    }

    [Test]
    public void TakeMatches_PrefersClosestPair()
    {
        Enqueue(1000);
        var b = Enqueue(1040);
        var c = Enqueue(1045);

        var matches = Queue.TakeMatches();

        Assert.That(matches, Has.Count.EqualTo(1));
        Assert.That(new[] { matches[0].A, matches[0].B }, Is.EquivalentTo(new[] { b, c }));
    }

    [Test]
    public void TakeMatches_GapTooLarge_WaitsUntilWindowWidens()
    {
        Enqueue(1200);
        Enqueue(1300);

        Assert.That(Queue.TakeMatches(), Is.Empty);

        Time.Advance(TimeSpan.FromSeconds(5));

        Assert.That(Queue.TakeMatches(), Has.Count.EqualTo(1));
    }

    [Test]
    public void TakeMatches_GapAboveMaximum_NeverMatches()
    {
        Enqueue(1000);
        Enqueue(1500);

        Time.Advance(TimeSpan.FromHours(1));

        Assert.That(Queue.TakeMatches(), Is.Empty);
    }

    [Test]
    public void TakeMatches_NewcomerWithNarrowWindow_IsNotMatchedAcrossLargeGap()
    {
        Enqueue(1200);
        Time.Advance(TimeSpan.FromSeconds(30));
        Enqueue(1400);

        Assert.That(Queue.TakeMatches(), Is.Empty);
    }
}
