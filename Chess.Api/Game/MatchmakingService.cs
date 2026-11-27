using Chess.Model.Chess.Game;
using Chess.Orchestrator.Matchmaking;
using Microsoft.AspNetCore.SignalR;

namespace Chess.Api.Game;

public record MatchFoundDto(string GameId);

// Pairs queued players once a second, creates their game and tells both clients, which then call JoinGame.
public class MatchmakingService(
    IServiceScopeFactory scopeFactory,
    IMatchmakingQueue queue,
    IHubContext<ChessHub> hub,
    ILogger<MatchmakingService> logger) : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(PollInterval);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            foreach (var (a, b) in queue.TakeMatches())
            {
                try
                {
                    await StartMatchAsync(a, b, stoppingToken);
                }
                catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
                {
                    logger.LogError(ex, "Failed to start match between {PlayerA} and {PlayerB}; requeueing", a.PlayerId, b.PlayerId);
                    queue.Enqueue(a);
                    queue.Enqueue(b);
                }
            }
        }
    }

    private async Task StartMatchAsync(PlayerQueueEntry a, PlayerQueueEntry b, CancellationToken ct)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var orchestrator = scope.ServiceProvider.GetRequiredService<IGameOrchestrator>();
        var game = await orchestrator.CreateMatchedGameAsync(a.PlayerId, b.PlayerId, a.TimeControl, ct);

        await hub.Clients.Clients(a.ConnectionId, b.ConnectionId).SendAsync("MatchFound", new MatchFoundDto(game.Id), ct);
    }
}
