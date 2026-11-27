using Chess.Api.Game;
using Chess.Model.Chess.Game;
using Matchmaking.Service.Matchmaking;
using Microsoft.AspNetCore.SignalR;

namespace Matchmaking.Service;

public class MatchmakingService(
    IServiceScopeFactory scopeFactory, 
    MatchmakingQueue queue, 
    IHubContext<ChessHub> hub, 
    ILogger<MatchmakingService> logger
    ) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        while (await timer.WaitForNextTickAsync(ct))
        {
            foreach (var (a, b) in queue.TakeMatches())
            {
                try
                {
                    await using var scope = scopeFactory.CreateAsyncScope();
                    var orchestrator = scope.ServiceProvider.GetRequiredService<IGameOrchestrator>();
                    var game = await orchestrator.CreateGameAsync(a.PlayerId, preferredTeam: null, a.TimeControl, ct);

                    await hub.Clients.Clients(a.ConnectionId, b.ConnectionId)
                        .SendAsync("MatchFound", game.Id, ct);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    logger.LogError(ex, "Failed to start match between {PlayerA} and {PlayerB}; requeueing", a.PlayerId, b.PlayerId);
                    queue.Enqueue(a);
                    queue.Enqueue(b);
                }
            }
        }
    }
}