import { render, screen } from "@testing-library/react";
import RankingCountdown, { SHOW_RANKINGS_CLOSE_COUNTDOWN } from "./RankingCountdown";
import type { Episode } from "../../utils/Constants";

describe("RankingCountdown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows 'no upcoming episodes' when there are none with an airDate", () => {
    render(<RankingCountdown episodes={[]} />);
    expect(screen.getByText("No upcoming episodes scheduled.")).toBeInTheDocument();
  });

  it("only shows time until the episode airs when it hasn't aired yet", () => {
    const episodes: Episode[] = [
      { id: "e1", episodeNumber: 3, seasonId: "s1", airDate: "2026-01-01T02:00:00.000Z" },
    ];
    render(<RankingCountdown episodes={episodes} />);
    expect(screen.getByText(/Episode 3 airs in 2h 0m/)).toBeInTheDocument();
    expect(screen.queryByText(/Ranking opens in/)).not.toBeInTheDocument();
  });

  it("shows the given action beside the countdown", () => {
    const episodes: Episode[] = [
      { id: "e1", episodeNumber: 3, seasonId: "s1", airDate: "2026-01-01T02:00:00.000Z" },
    ];
    render(<RankingCountdown episodes={episodes} action={<button type="button">Edit Episode 2 ranking</button>} />);
    expect(screen.getByText(/Episode 3 airs in/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Episode 2 ranking" })).toBeInTheDocument();
  });

  it("only shows 'ranking opens in' once the episode has aired but ranking isn't open yet", () => {
    const episodes: Episode[] = [
      { id: "e1", episodeNumber: 3, seasonId: "s1", airDate: "2025-12-31T23:30:00.000Z" },
    ];
    render(<RankingCountdown episodes={episodes} />);
    expect(screen.queryByText(/airs in/)).not.toBeInTheDocument();
    expect(screen.getByText(/Ranking opens in 30m/)).toBeInTheDocument();
  });

  it("counts down to the pre-season opening, and ignores the pre-season row as an episode", () => {
    const episodes: Episode[] = [
      { id: "pre", episodeNumber: 0, seasonId: "s1", isPreSeason: true },
      { id: "e1", episodeNumber: 1, seasonId: "s1", airDate: "2026-01-03T00:00:00.000Z" },
    ];
    render(<RankingCountdown episodes={episodes} startDate="2026-01-02T00:00:00.000Z" />);
    expect(screen.getByText(/Pre-season ranking opens in 1d 0h/)).toBeInTheDocument();
    expect(screen.getByText(/Episode 1 airs in 2d 0h/)).toBeInTheDocument();
  });

  it("counts down to the pre-season locking once it's open", () => {
    const episodes: Episode[] = [{ id: "e1", episodeNumber: 1, seasonId: "s1", airDate: "2026-01-03T00:00:00.000Z" }];
    render(<RankingCountdown episodes={episodes} startDate="2025-12-01T00:00:00.000Z" />);
    expect(screen.getByText(/Pre-season ranking locks in 2d 0h/)).toBeInTheDocument();
    expect(screen.getByText(/Episode 1 airs in 2d 0h/)).toBeInTheDocument();
    // Episode 1's ranking only matters once the pre-season has locked.
    expect(screen.queryByText(/Ranking opens in/)).not.toBeInTheDocument();
  });

  it("shows 'ranking opens in' again once the pre-season has locked", () => {
    vi.setSystemTime(new Date("2026-01-03T00:30:00.000Z"));
    const episodes: Episode[] = [{ id: "e1", episodeNumber: 1, seasonId: "s1", airDate: "2026-01-03T00:00:00.000Z" }];
    render(<RankingCountdown episodes={episodes} startDate="2025-12-01T00:00:00.000Z" />);
    expect(screen.queryByText(/Pre-season ranking locks in/)).not.toBeInTheDocument();
    expect(screen.getByText(/Ranking opens in 30m/)).toBeInTheDocument();
  });

  it("DAILY mode with no premiere date announced yet", () => {
    render(<RankingCountdown episodes={[]} rankingMode="DAILY" premiereDate={null} />);
    expect(screen.getByText("Season premiere date not yet announced.")).toBeInTheDocument();
  });

  it("DAILY mode counts down to the premiere before it airs", () => {
    render(<RankingCountdown episodes={[]} rankingMode="DAILY" premiereDate="2026-01-02T00:00:00.000Z" />);
    expect(screen.getByText(/Season premieres in 1d 0h/)).toBeInTheDocument();
  });

  it("DAILY mode counts down to the next daily reset once premiered", () => {
    render(<RankingCountdown episodes={[]} rankingMode="DAILY" premiereDate="2025-12-01T00:00:00.000Z" />);
    expect(screen.getByText(/Next ranking opens in/)).toBeInTheDocument();
  });

  it("shows the season-ended message once endDate has passed (both modes)", () => {
    const { unmount } = render(<RankingCountdown episodes={[]} endDate="2025-12-31T00:00:00.000Z" />);
    expect(screen.getByText("This season has ended — rankings are closed.")).toBeInTheDocument();
    unmount();
    render(<RankingCountdown episodes={[]} rankingMode="DAILY" premiereDate="2025-12-01T05:00:00.000Z" endDate="2025-12-31T00:00:00.000Z" />);
    expect(screen.getByText("This season has ended — rankings are closed.")).toBeInTheDocument();
  });

  it("adds that results are on their way while the finale's results are pending", () => {
    render(<RankingCountdown episodes={[]} endDate="2025-12-31T00:00:00.000Z" resultsPending />);
    expect(screen.getByText("This season has ended — rankings are closed. Final results are on their way.")).toBeInTheDocument();
  });

  it("shows 'Rankings close in' while an endDate is in the future (only while the countdown is enabled)", () => {
    const episodes: Episode[] = [
      { id: "e1", episodeNumber: 3, seasonId: "s1", airDate: "2026-01-01T02:00:00.000Z" },
    ];
    render(<RankingCountdown episodes={episodes} endDate="2026-01-03T00:00:00.000Z" />);
    if (SHOW_RANKINGS_CLOSE_COUNTDOWN) {
      expect(screen.getByText(/Rankings close in 2d 0h/)).toBeInTheDocument();
    } else {
      expect(screen.queryByText(/Rankings close in/)).not.toBeInTheDocument();
    }
    expect(screen.getByText(/Episode 3 airs in/)).toBeInTheDocument();
  });

  it("doesn't count down to an episode whose ranking would only open after the season ends", () => {
    const episodes: Episode[] = [
      { id: "e1", episodeNumber: 3, seasonId: "s1", airDate: "2026-01-01T02:00:00.000Z" },
    ];
    render(<RankingCountdown episodes={episodes} endDate="2026-01-01T02:30:00.000Z" />);
    expect(screen.queryByText(/Episode 3 airs in/)).not.toBeInTheDocument();
    expect(screen.getByText("No upcoming episodes scheduled.")).toBeInTheDocument();
  });
});
