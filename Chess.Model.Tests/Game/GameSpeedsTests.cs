using Chess.Model.Chess.Game;

namespace Chess.Model.Tests.Game;

public class GameSpeedsTests
{
    [Theory]
    [InlineData(60, 0, GameSpeed.Bullet)]
    [InlineData(120, 1, GameSpeed.Bullet)]   // 160s estimated
    [InlineData(180, 0, GameSpeed.Blitz)]    // boundary belongs to the slower speed
    [InlineData(180, 2, GameSpeed.Blitz)]    // 260s
    [InlineData(300, 0, GameSpeed.Blitz)]
    [InlineData(300, 5, GameSpeed.Rapid)]    // 500s
    [InlineData(600, 0, GameSpeed.Rapid)]
    [InlineData(900, 10, GameSpeed.Rapid)]   // 1300s
    [InlineData(1500, 0, GameSpeed.Classical)]
    [InlineData(1800, 20, GameSpeed.Classical)]
    public void Classify_UsesInitialPlusFortyIncrements(int initialSeconds, int incrementSeconds, GameSpeed expected)
    {
        Assert.Equal(expected, GameSpeeds.Classify(initialSeconds, incrementSeconds));
    }

    [Fact]
    public void Classify_NoClock_IsUntimed()
    {
        Assert.Equal(GameSpeed.Untimed, GameSpeeds.Classify(null, null));
    }

    [Theory]
    [InlineData(GameSpeed.Bullet)]
    [InlineData(GameSpeed.Blitz)]
    [InlineData(GameSpeed.Rapid)]
    [InlineData(GameSpeed.Classical)]
    public void Bounds_AgreeWithClassify(GameSpeed speed)
    {
        var (from, to) = GameSpeeds.Bounds(speed)!.Value;

        Assert.Equal(speed, GameSpeeds.Classify(from, 0));
        if (to != int.MaxValue)
            Assert.NotEqual(speed, GameSpeeds.Classify(to, 0));
    }

    [Fact]
    public void Bounds_Untimed_IsNull()
    {
        Assert.Null(GameSpeeds.Bounds(GameSpeed.Untimed));
    }
}
