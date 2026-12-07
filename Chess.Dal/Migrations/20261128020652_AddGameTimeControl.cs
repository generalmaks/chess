using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Chess.Dal.Migrations
{
    /// <inheritdoc />
    public partial class AddGameTimeControl : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "IncrementSeconds",
                table: "Games",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "InitialSeconds",
                table: "Games",
                type: "integer",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "IncrementSeconds",
                table: "Games");

            migrationBuilder.DropColumn(
                name: "InitialSeconds",
                table: "Games");
        }
    }
}
