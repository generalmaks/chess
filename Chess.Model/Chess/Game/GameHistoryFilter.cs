using Chess.Model.Chess.Pieces.Chess;

namespace Chess.Model.Chess.Game;

public enum GameSpeed
{
    Bullet,
    Blitz,
    Rapid,
    Classical,
    // No clock. Games recorded before time controls were stored also count as untimed.
    Untimed,
}

public enum GameOutcome
{
    Win,
    Draw,
    Loss,
}

public enum GameHistorySort
{
    Newest,
    Oldest,
    OpponentEloHighest,
    OpponentEloLowest,
    MostMoves,
    FewestMoves,
}

// Narrows a player's game history. Every criterion is optional; null means "any".
public sealed record GameHistoryFilter
{
    public static readonly GameHistoryFilter None = new();

    public GameSpeed? Speed { get; init; }
    public Team? Color { get; init; }
    public GameOutcome? Outcome { get; init; }
    public int? MinOpponentElo { get; init; }
    public int? MaxOpponentElo { get; init; }
    // Case-insensitive substring of the opponent's username.
    public string? Opponent { get; init; }
    public GameHistorySort Sort { get; init; } = GameHistorySort.Newest;
}
