namespace Chess.Model.Chess.Game;

// Buckets time controls by expected game length, initial + 40 × increment, the same way
// most chess sites do: 3+2 is blitz, 10+0 is rapid.
public static class GameSpeeds
{
    public const int IncrementMovesEstimate = 40;
    public const int BlitzFromSeconds = 180;
    public const int RapidFromSeconds = 480;
    public const int ClassicalFromSeconds = 1500;

    public static int EstimatedSeconds(int initialSeconds, int incrementSeconds) =>
        initialSeconds + IncrementMovesEstimate * incrementSeconds;

    public static GameSpeed Classify(int? initialSeconds, int? incrementSeconds)
    {
        if (initialSeconds is null)
            return GameSpeed.Untimed;

        var estimated = EstimatedSeconds(initialSeconds.Value, incrementSeconds ?? 0);
        return estimated < BlitzFromSeconds ? GameSpeed.Bullet
            : estimated < RapidFromSeconds ? GameSpeed.Blitz
            : estimated < ClassicalFromSeconds ? GameSpeed.Rapid
            : GameSpeed.Classical;
    }

    // [from, to) bounds of a speed's estimated length; null for Untimed.
    public static (int From, int To)? Bounds(GameSpeed speed) => speed switch
    {
        GameSpeed.Bullet => (0, BlitzFromSeconds),
        GameSpeed.Blitz => (BlitzFromSeconds, RapidFromSeconds),
        GameSpeed.Rapid => (RapidFromSeconds, ClassicalFromSeconds),
        GameSpeed.Classical => (ClassicalFromSeconds, int.MaxValue),
        _ => null,
    };
}
