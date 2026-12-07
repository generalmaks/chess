namespace Chess.Model.Chess.Game;

public sealed record NewGame
{
    public required Guid Id { get; init; }
    public required DateTime CreatedAtUtc { get; init; }
    public Guid? WhitePlayerId { get; init; }
    public Guid? BlackPlayerId { get; init; }
    // Null for untimed games.
    public int? InitialSeconds { get; init; }
    public int? IncrementSeconds { get; init; }
}
