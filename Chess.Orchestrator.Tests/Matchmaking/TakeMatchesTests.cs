namespace Chess.Orchestrator.Tests.Matchmaking;

public class TakeMatchesTests : MatchmakingQueueTestBase
{
    [Fact]
    public void TakeMatches_EmptyQueue_ReturnsNothing()
    {
        Assert.Empty(Queue.TakeMatches());
    }

    [Fact]
    public void TakeMatches_SinglePlayer_ReturnsNothing()
    {
        Enqueue(1200);

        Assert.Empty(Queue.TakeMatches());
    }

    [Fact]
    public void TakeMatches_TwoCloseRatedPlayers_MatchesAndRemovesThem()
    {
        var a = Enqueue(1200);
        var b = Enqueue(1230);

        var match = Assert.Single(Queue.TakeMatches());

        Assert.Equivalent(new[] { a, b }, new[] { match.A, match.B });
        Assert.False(Queue.Contains(a.PlayerId));
        Assert.False(Queue.Contains(b.PlayerId));
    }

    [Fact]
    public void TakeMatches_DifferentTimeControls_DoNotMatch()
    {
        Enqueue(1200, Blitz);
        Enqueue(1200, Rapid);

        Assert.Empty(Queue.TakeMatches());
    }

    [Fact]
    public void TakeMatches_PrefersClosestPair()
    {
        Enqueue(1000);
        var b = Enqueue(1040);
        var c = Enqueue(1045);

        var match = Assert.Single(Queue.TakeMatches());

        Assert.Equivalent(new[] { b, c }, new[] { match.A, match.B });
    }

    [Fact]
    public void TakeMatches_GapTooLarge_WaitsUntilWindowWidens()
    {
        Enqueue(1200);
        Enqueue(1300);

        Assert.Empty(Queue.TakeMatches());

        Time.Advance(TimeSpan.FromSeconds(5));

        Assert.Single(Queue.TakeMatches());
    }

    [Fact]
    public void TakeMatches_GapAboveMaximum_NeverMatches()
    {
        Enqueue(1000);
        Enqueue(1500);

        Time.Advance(TimeSpan.FromHours(1));

        Assert.Empty(Queue.TakeMatches());
    }

    [Fact]
    public void TakeMatches_NewcomerWithNarrowWindow_IsNotMatchedAcrossLargeGap()
    {
        Enqueue(1200);
        Time.Advance(TimeSpan.FromSeconds(30));
        Enqueue(1400);

        Assert.Empty(Queue.TakeMatches());
    }
}
