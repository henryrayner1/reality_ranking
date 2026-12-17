import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../test/renderWithProviders";
import RankingComponent2 from "./RankingComponent2";
import * as queries from "../../hooks/queries";
import * as util from "../../utils/util";
import type { Show, Season, Episode, Contestant, Ranking } from "../../utils/Constants";

// EpisodeComponent's own render/drag surface is covered by Episode.test.tsx;
// mocking it here isolates RankingComponent2's own state logic
// (activate/reorder/tab-switch/submit) from Episode's rendering and from
// @dnd-kit's pointer pipeline entirely.
vi.mock("../Episode/Episode", () => ({
  default: (props: any) => (
    <div data-testid={`episode-${props.currEpisode.episodeNumber}`}>
      <span data-testid={`active-${props.currEpisode.episodeNumber}`}>
        {props.isActive ? "active" : "inactive"}
      </span>
      <span data-testid={`order-${props.currEpisode.episodeNumber}`}>
        {props.activeContestants.join(",")}
      </span>
      <span data-testid={`eliminated-${props.currEpisode.episodeNumber}`}>
        {props.eliminatedContestants.join(",")}
      </span>
      <span data-testid={`heading-class-${props.currEpisode.episodeNumber}`}>{props.headingClassName ?? ""}</span>
      <button onClick={props.onActivate}>activate-{props.currEpisode.episodeNumber}</button>
      <button onClick={() => props.onReorder([...props.activeContestants].reverse())}>
        reorder-{props.currEpisode.episodeNumber}
      </button>
    </div>
  ),
}));

const contestants: Contestant[] = [
  { id: "c1", name: "Alice", seasonId: "se1" },
  { id: "c2", name: "Bob", seasonId: "se1" },
];

const episode1: Episode = { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: "2020-01-01T00:00:00.000Z" };

const season: Season = {
  id: "se1",
  showId: "s1",
  seasonNumber: 1,
  contestants,
  episodes: [episode1],
};

const show: Show = { id: "s1", name: "Survivor", rankingMode: "EPISODE" };
const showTree = { ...show, seasons: [season] };

const loggedInUser = { id: "u1", email: "a@b.com", accountType: "USER" as const };

const emptyQuery = { data: [], isLoading: false, isError: false } as any;

describe("RankingComponent2", () => {
  beforeEach(() => {
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [show], isLoading: false } as any);
    vi.spyOn(queries, "useShowTree").mockReturnValue({ data: showTree, isLoading: false } as any);
    vi.spyOn(queries, "useUserRankings").mockReturnValue(emptyQuery);
    vi.spyOn(queries, "useEliminations").mockReturnValue(emptyQuery);
    vi.spyOn(util, "submitRankings").mockResolvedValue({} as any);
  });

  const renderPage = (preloadedState: any = { user: { value: loggedInUser } }) =>
    renderWithProviders(<RankingComponent2 />, {
      route: "/ranking/survivor",
      routePath: "/ranking/:showSlug",
      preloadedState,
    });

  it("shows the placeholder when not logged in (rankingContainer is gated on user)", () => {
    renderPage({ user: { value: null } });
    expect(screen.queryByTestId("episode-1")).not.toBeInTheDocument();
  });

  it("renders the rankable episode as an inactive slot initially", () => {
    renderPage();
    expect(screen.getByTestId("active-1")).toHaveTextContent("inactive");
  });

  it("shows a placeholder when the season has no contestants", () => {
    vi.spyOn(queries, "useShowTree").mockReturnValue({
      data: { ...showTree, seasons: [{ ...season, contestants: [] }] },
      isLoading: false,
    } as any);
    renderPage();
    expect(screen.getByText("No contestants have been added to this season yet.")).toBeInTheDocument();
  });

  it("shows a placeholder when the season has no rankable episodes", () => {
    vi.spyOn(queries, "useShowTree").mockReturnValue({
      data: { ...showTree, seasons: [{ ...season, episodes: [] }] },
      isLoading: false,
    } as any);
    renderPage();
    expect(screen.getByText("No episodes have been added to this season yet.")).toBeInTheDocument();
  });

  it("activating an episode seeds its order alphabetically (no prior ranking) and adds a remove chip", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByText("activate-1"));
    expect(screen.getByTestId("active-1")).toHaveTextContent("active");
    expect(screen.getByTestId("order-1")).toHaveTextContent("c1,c2");
    expect(screen.getByRole("button", { name: "Remove Episode 1" })).toBeInTheDocument();
  });

  it("keeps a contestant rankable in Favorite the episode they go home, but locks them in Winner", async () => {
    // Bob went home in episode 1.
    vi.spyOn(queries, "useEliminations").mockReturnValue({
      data: [{ episodeId: "e1", episodeNumber: 1, seasonId: "se1", eliminationType: "", contestantIds: ["c2"] }],
      isLoading: false,
    } as any);
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByText("activate-1"));
    expect(screen.getByTestId("order-1")).toHaveTextContent("c1,c2");
    expect(screen.getByTestId("eliminated-1")).toHaveTextContent("");

    await user.click(screen.getByText("Winner"));
    await user.click(screen.getByText("activate-1"));
    expect(screen.getByTestId("order-1")).toHaveTextContent(/^c1$/);
    expect(screen.getByTestId("eliminated-1")).toHaveTextContent("c2");
  });

  it("reordering updates the order the mocked EpisodeComponent receives", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByText("activate-1"));
    await user.click(screen.getByText("reorder-1"));
    expect(screen.getByTestId("order-1")).toHaveTextContent("c2,c1");
  });

  it("preserves an active episode's order across Favorite/Winner tab switches", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByText("activate-1"));
    await user.click(screen.getByText("reorder-1"));
    expect(screen.getByTestId("order-1")).toHaveTextContent("c2,c1");

    await user.click(screen.getByText("Winner"));
    // Winner tab has its own independent active set — episode 1 starts
    // inactive there since only Favorite was activated.
    expect(screen.getByTestId("active-1")).toHaveTextContent("inactive");

    await user.click(screen.getByText("Favorite"));
    expect(screen.getByTestId("active-1")).toHaveTextContent("active");
    expect(screen.getByTestId("order-1")).toHaveTextContent("c2,c1");
  });

  it("removing an active episode via its chip clears its active state and order", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByText("activate-1"));
    await user.click(screen.getByRole("button", { name: "Remove Episode 1" }));
    expect(screen.getByTestId("active-1")).toHaveTextContent("inactive");
    expect(screen.queryByRole("button", { name: "Remove Episode 1" })).not.toBeInTheDocument();
  });

  it("keeps Submit Rankings disabled until an episode is activated", async () => {
    const user = userEvent.setup();
    renderPage();
    const submitButton = screen.getByText("Submit Rankings");
    expect(submitButton.className).toContain("button-inactive");

    await user.click(screen.getByText("activate-1"));
    expect(submitButton.className).not.toContain("button-inactive");
  });

  it("submitting flattens active episodes across both rank types and clears active state on success", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByText("activate-1"));
    await user.click(screen.getByText("Submit Rankings"));
    await user.click(await screen.findByText("Confirm"));

    expect(util.submitRankings).toHaveBeenCalledWith(
      [{ userId: "u1", episodeId: "e1", rankings: ["c1", "c2"], type: "FAVORITE" }],
      expect.anything()
    );

    expect(await screen.findByText("Your rankings have been successfully submitted!")).toBeInTheDocument();
    await user.click(screen.getByText("Close"));
    expect(screen.getByTestId("active-1")).toHaveTextContent("inactive");
  });

  it("renders an already-submitted episode as a past-rankings column instead of the (mocked) EpisodeComponent", () => {
    const pastRanking: Ranking = {
      id: "r1",
      userId: "u1",
      episodeId: "e1",
      type: "FAVORITE",
      contestantIds: ["c2", "c1"],
      episode: { ...episode1 },
    };
    vi.spyOn(queries, "useUserRankings").mockReturnValue({ data: [pastRanking], isLoading: false } as any);
    renderPage();
    expect(screen.queryByTestId("episode-1")).not.toBeInTheDocument();
    expect(screen.getByText("BOB")).toBeInTheDocument();
    expect(screen.getByText("ALICE")).toBeInTheDocument();
  });

  describe("admin editing a past ranking", () => {
    const pastRanking: Ranking = { id: "r1", userId: "u1", episodeId: "e1", type: "FAVORITE", contestantIds: ["c2", "c1"], episode: { ...episode1 } };
    const admin = { user: { value: { ...loggedInUser, accountType: "ADMIN" } } };
    beforeEach(() => {
      vi.spyOn(queries, "useUserRankings").mockReturnValue({ data: [pastRanking], isLoading: false } as any);
    });

    it("isn't offered to non-admins", () => {
      renderPage();
      expect(screen.queryByRole("button", { name: /Edit Favorite ranking/ })).not.toBeInTheDocument();
    });

    it("re-orders the column and saves the new order", async () => {
      const update = vi.spyOn(util, "updateRanking").mockResolvedValue({} as any);
      const user = userEvent.setup();
      renderPage(admin);
      await user.click(screen.getByRole("button", { name: "Edit Favorite ranking for episode 1" }));
      expect(screen.getByText("Editing your Favorite ranking for Episode 1")).toBeInTheDocument();
      // The column is now the (mocked) draggable EpisodeComponent, seeded with the saved order.
      expect(screen.getByTestId("order-1")).toHaveTextContent("c2,c1");
      await user.click(screen.getByText("reorder-1"));
      await user.click(screen.getByRole("button", { name: "Save" }));
      expect(update).toHaveBeenCalledWith({ id: "r1", contestantIds: ["c1", "c2"] }, expect.anything());
      expect(await screen.findByText("BOB")).toBeInTheDocument();
      expect(screen.queryByText(/Editing your/)).not.toBeInTheDocument();
    });

    it("seeds a Favorite edit with the contestant who went home that episode", async () => {
      // Bob went home in episode 1; this old ranking left him out.
      vi.spyOn(queries, "useUserRankings").mockReturnValue({ data: [{ ...pastRanking, contestantIds: ["c1"] }], isLoading: false } as any);
      vi.spyOn(queries, "useEliminations").mockReturnValue({
        data: [{ episodeId: "e1", episodeNumber: 1, seasonId: "se1", eliminationType: "", contestantIds: ["c2"] }],
        isLoading: false,
      } as any);
      const user = userEvent.setup();
      renderPage(admin);
      await user.click(screen.getByRole("button", { name: "Edit Favorite ranking for episode 1" }));
      expect(screen.getByTestId("order-1")).toHaveTextContent("c1,c2");
    });

    it("cancels without saving", async () => {
      const update = vi.spyOn(util, "updateRanking").mockResolvedValue({} as any);
      const user = userEvent.setup();
      renderPage(admin);
      await user.click(screen.getByRole("button", { name: "Edit Favorite ranking for episode 1" }));
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(update).not.toHaveBeenCalled();
      expect(screen.queryByTestId("episode-1")).not.toBeInTheDocument();
    });
  });

  describe("editing your latest ranking before the next episode airs", () => {
    const upcoming: Episode = { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: "2999-01-01T00:00:00.000Z" };
    const aired: Episode = { ...upcoming, airDate: "2020-01-08T00:00:00.000Z" };
    const pastRanking: Ranking = { id: "r1", userId: "u1", episodeId: "e1", type: "FAVORITE", contestantIds: ["c2", "c1"], episode: { ...episode1 } };
    const withEpisodes = (...episodes: Episode[]) =>
      vi.spyOn(queries, "useShowTree").mockReturnValue({
        data: { ...show, seasons: [{ ...season, episodes }] },
        isLoading: false,
      } as any);
    beforeEach(() => {
      vi.spyOn(queries, "useUserRankings").mockReturnValue({ data: [pastRanking], isLoading: false } as any);
    });

    const bothSubmitted = () =>
      vi.spyOn(queries, "useUserRankings").mockReturnValue({
        data: [pastRanking, { ...pastRanking, id: "r2", type: "WINNER", contestantIds: ["c1", "c2"] }],
        isLoading: false,
      } as any);

    it("opens an edit mode on the submitted column, separate from Submit Rankings", async () => {
      withEpisodes(episode1, upcoming);
      const user = userEvent.setup();
      renderPage();
      // Non-admins never get the per-column heading buttons.
      expect(screen.queryByRole("button", { name: /^Edit Favorite ranking/ })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Edit your rankings for episode 1" })).toHaveTextContent("Edit Episode 1 ranking");
      await user.click(screen.getByRole("button", { name: "Edit your rankings for episode 1" }));
      expect(screen.getByTestId("active-1")).toHaveTextContent("active");
      expect(screen.getByTestId("order-1")).toHaveTextContent("c2,c1");
      // Not an active episode: no chip, and Submit Rankings stays disabled.
      expect(screen.queryByRole("button", { name: "Remove Episode 1" })).not.toBeInTheDocument();
      expect(screen.getByText("Submit Rankings")).toHaveClass("button-inactive");
      expect(screen.getByText(/Editing Episode 1 · No changes yet/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
      expect(screen.queryByRole("button", { name: /Edit your/ })).not.toBeInTheDocument();
    });

    it("saves only the ranking that changed", async () => {
      withEpisodes(episode1, upcoming);
      bothSubmitted();
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByRole("button", { name: "Edit your rankings for episode 1" }));
      await user.click(screen.getByText("reorder-1"));
      expect(screen.getByText(/Editing Episode 1 · Favorite changed/)).toBeInTheDocument();
      expect(screen.getByText("Submit Rankings")).toHaveClass("button-inactive");
      await user.click(screen.getByRole("button", { name: "Save Favorite" }));
      expect(util.submitRankings).toHaveBeenCalledWith(
        [{ userId: "u1", episodeId: "e1", type: "FAVORITE", rankings: ["c1", "c2"] }],
        expect.anything()
      );
      expect(await screen.findByRole("button", { name: "Edit your rankings for episode 1" })).toBeInTheDocument();
    });

    it("keeps both drafts across tab switches and saves both together", async () => {
      withEpisodes(episode1, upcoming);
      bothSubmitted();
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByRole("button", { name: "Edit your rankings for episode 1" }));
      await user.click(screen.getByText("reorder-1"));
      await user.click(screen.getByText("Winner"));
      expect(screen.getByTestId("order-1")).toHaveTextContent("c1,c2");
      await user.click(screen.getByText("reorder-1"));
      await user.click(screen.getByText("Favorite"));
      expect(screen.getByTestId("order-1")).toHaveTextContent("c1,c2");
      expect(screen.getByText(/Favorite & Winner changed/)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Save both" }));
      expect(util.submitRankings).toHaveBeenCalledWith(
        [
          { userId: "u1", episodeId: "e1", type: "FAVORITE", rankings: ["c1", "c2"] },
          { userId: "u1", episodeId: "e1", type: "WINNER", rankings: ["c2", "c1"] },
        ],
        expect.anything()
      );
    });

    it("leaves an unsubmitted type alone", async () => {
      withEpisodes(episode1, upcoming);
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByRole("button", { name: "Edit your rankings for episode 1" }));
      await user.click(screen.getByText("Winner"));
      // Winner was never submitted: its ordinary, not-yet-activated column.
      expect(screen.getByTestId("active-1")).toHaveTextContent("inactive");
    });

    it("cancels without saving, showing the submitted column again", async () => {
      withEpisodes(episode1, upcoming);
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByRole("button", { name: "Edit your rankings for episode 1" }));
      await user.click(screen.getByText("reorder-1"));
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      expect(util.submitRankings).not.toHaveBeenCalled();
      expect(screen.queryByTestId("episode-1")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Edit your rankings for episode 1" })).toBeInTheDocument();
    });

    it("isn't offered once the next episode has aired", () => {
      withEpisodes(episode1, aired);
      renderPage();
      expect(screen.queryByRole("button", { name: /Edit your/ })).not.toBeInTheDocument();
    });

    it("isn't offered with no next episode scheduled", () => {
      withEpisodes(episode1);
      renderPage();
      expect(screen.queryByRole("button", { name: /Edit your/ })).not.toBeInTheDocument();
    });

    it("only offers the latest submission", () => {
      const episode3: Episode = { id: "e3", episodeNumber: 3, seasonId: "se1", airDate: "2999-01-08T00:00:00.000Z" };
      withEpisodes(episode1, aired, episode3);
      vi.spyOn(queries, "useUserRankings").mockReturnValue({
        data: [pastRanking, { ...pastRanking, id: "r2", episodeId: "e2", episode: { ...aired } }],
        isLoading: false,
      } as any);
      renderPage();
      expect(screen.getByRole("button", { name: "Edit your rankings for episode 2" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Edit your rankings for episode 1" })).not.toBeInTheDocument();
    });
  });

  it("locks unranked episodes, disables Submit and shows the ended message once the season's endDate has passed", () => {
    vi.spyOn(queries, "useShowTree").mockReturnValue({
      data: { ...showTree, seasons: [{ ...season, endDate: "2021-01-01T00:00:00.000Z" }] },
      isLoading: false,
    } as any);
    renderPage();
    // Rendered via lockedEpisodeElements instead of the (mocked) EpisodeComponent.
    expect(screen.queryByTestId("episode-1")).not.toBeInTheDocument();
    expect(screen.getByText("Submit Rankings")).toHaveClass("button-inactive");
    expect(screen.getByText("This season has ended — rankings are closed.")).toBeInTheDocument();
  });

  it("keeps episodes rankable while the season's endDate is still in the future", () => {
    vi.spyOn(queries, "useShowTree").mockReturnValue({
      data: { ...showTree, seasons: [{ ...season, endDate: "2999-01-01T00:00:00.000Z" }] },
      isLoading: false,
    } as any);
    renderPage();
    expect(screen.getByTestId("active-1")).toHaveTextContent("inactive");
  });

  describe("locking episodes skipped over", () => {
    const episode2: Episode = { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: "2020-01-08T00:00:00.000Z" };
    const episode3: Episode = { id: "e3", episodeNumber: 3, seasonId: "se1", airDate: "2020-01-15T00:00:00.000Z" };
    const favoriteEpisode2: Ranking = { id: "r2", userId: "u1", episodeId: "e2", type: "FAVORITE", contestantIds: ["c2", "c1"], episode: { ...episode2 } };

    beforeEach(() => {
      vi.spyOn(queries, "useShowTree").mockReturnValue({
        data: { ...showTree, seasons: [{ ...season, episodes: [episode1, episode2, episode3] }] },
        isLoading: false,
      } as any);
      vi.spyOn(queries, "useUserRankings").mockReturnValue({ data: [favoriteEpisode2], isLoading: false } as any);
    });

    it("locks an unranked episode once a later one has been submitted, but not later ones", () => {
      renderPage();
      // Episode 1 is locked; episode 2 is a past column; episode 3 is still open.
      expect(screen.queryByTestId("episode-1")).not.toBeInTheDocument();
      expect(screen.queryByTestId("episode-2")).not.toBeInTheDocument();
      expect(screen.getByTestId("active-3")).toHaveTextContent("inactive");
      expect(screen.getAllByText("1").some((el) => el.classList.contains("episode-heading"))).toBe(true);
    });

    it("only counts submissions of the tab's own ranking type", async () => {
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByText("Winner"));
      expect(screen.getByTestId("active-1")).toHaveTextContent("inactive");
      expect(screen.getByTestId("active-2")).toHaveTextContent("inactive");
    });
  });

  describe("The Traitors' Winner ranking", () => {
    const traitorsContestants: Contestant[] = [
      { id: "c1", name: "Alice", seasonId: "se1", team: "FAITHFUL" },
      { id: "c2", name: "Bob", seasonId: "se1", team: "TRAITOR" },
      // No team set: grouped with the Faithfuls.
      { id: "c3", name: "Cara", seasonId: "se1" },
    ];
    const withTraitors = (cs: Contestant[] = traitorsContestants) =>
      vi.spyOn(queries, "useShowTree").mockReturnValue({
        data: { ...showTree, format: "TRAITORS", seasons: [{ ...season, contestants: cs }] },
        isLoading: false,
      } as any);

    const card = (name: "Traitors" | "Faithfuls") => within(screen.getByRole("region", { name: `${name} ranking` }));

    it("ranks each team in its own card, numbered from 1, and sends both orders for the server to stack", async () => {
      withTraitors();
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByText("Winner"));
      // Each card has its own 1..n ranks.
      expect(card("Traitors").getAllByText(/^\d$/).map((n) => n.textContent)).toEqual(["1"]);
      expect(card("Faithfuls").getAllByText(/^\d$/).map((n) => n.textContent)).toEqual(["1", "2"]);

      // Opening one card doesn't open the other.
      await user.click(card("Faithfuls").getByText("activate-1"));
      expect(card("Faithfuls").getByTestId("order-1")).toHaveTextContent("c1,c3");
      expect(card("Faithfuls").getByTestId("active-1")).toHaveTextContent("active");
      expect(card("Traitors").getByTestId("active-1")).toHaveTextContent("inactive");
      // The season-winner pick sits with the active episode's chip.
      expect(screen.getByText("Who do you think will win the season?")).toBeInTheDocument();
      // Submit needs a team pick.
      expect(screen.getByText("Submit Rankings")).toHaveClass("button-inactive");

      // Reordering a card only touches that card's players.
      await user.click(card("Faithfuls").getByText("reorder-1"));
      expect(card("Faithfuls").getByTestId("order-1")).toHaveTextContent("c3,c1");

      await user.click(screen.getByRole("button", { name: "Traitors" }));
      await user.click(card("Traitors").getByText("activate-1"));
      expect(card("Traitors").getByTestId("active-1")).toHaveTextContent("active");
      expect(card("Traitors").getByTestId("order-1")).toHaveTextContent("c2");
      expect(card("Traitors").getByTestId("heading-class-1")).toHaveTextContent("episode-heading-winner");
      expect(card("Faithfuls").getByTestId("heading-class-1")).toHaveTextContent("");

      await user.click(screen.getByText("Submit Rankings"));
      await user.click(await screen.findByText("Confirm"));
      expect(util.submitRankings).toHaveBeenCalledWith(
        [{ userId: "u1", episodeId: "e1", teamOrders: { FAITHFUL: ["c3", "c1"], TRAITOR: ["c2"] }, type: "WINNER", winningTeam: "TRAITOR" }],
        expect.anything()
      );
    });

    it("starts the winning-team pick empty, not copied from the last Winner ranking", async () => {
      const episode2: Episode = { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: "2020-01-08T00:00:00.000Z" };
      vi.spyOn(queries, "useShowTree").mockReturnValue({
        data: { ...showTree, format: "TRAITORS", seasons: [{ ...season, contestants: traitorsContestants, episodes: [episode1, episode2] }] },
        isLoading: false,
      } as any);
      const lastWinner: Ranking = {
        id: "r1", userId: "u1", episodeId: "e1", type: "WINNER", contestantIds: ["c2", "c1", "c3"], winningTeam: "TRAITOR", episode: { ...episode1 },
      };
      vi.spyOn(queries, "useUserRankings").mockReturnValue({ data: [lastWinner], isLoading: false } as any);
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByText("Winner"));
      await user.click(card("Faithfuls").getByText("activate-2"));
      expect(screen.getByRole("button", { name: "Traitors" })).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByRole("button", { name: "Faithfuls" })).toHaveAttribute("aria-pressed", "false");
      expect(screen.getByText("Submit Rankings")).toHaveClass("button-inactive");
    });

    it("reminds you on the Favorite tab while a Winner team pick is missing", async () => {
      withTraitors();
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByText("Winner"));
      await user.click(card("Traitors").getByText("activate-1"));
      expect(card("Faithfuls").getByTestId("active-1")).toHaveTextContent("inactive");
      await user.click(screen.getByText("Favorite"));
      expect(screen.getByText(/Pick a winning team for your Winner ranking of Episode 1/)).toBeInTheDocument();
    });

    it("needs no pick while only one team has players", async () => {
      withTraitors(contestants);
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByText("Winner"));
      expect(screen.getByText("No Traitors have been revealed yet.")).toBeInTheDocument();
      await user.click(card("Faithfuls").getByText("activate-1"));
      expect(screen.queryByRole("button", { name: "Traitors" })).not.toBeInTheDocument();
      expect(screen.queryByText("Who do you think will win the season?")).not.toBeInTheDocument();
      expect(screen.getByText("Submit Rankings")).not.toHaveClass("button-inactive");
    });

    it("keeps Favorite as one ordinary table", async () => {
      withTraitors();
      renderPage();
      expect(screen.queryByRole("region", { name: "Traitors ranking" })).not.toBeInTheDocument();
      expect(screen.getByTestId("order-1")).toHaveTextContent("c1,c2,c3");
    });
  });

  describe("pre-season column", () => {
    const preSeasonEpisode: Episode = { id: "pre", episodeNumber: 0, seasonId: "se1", isPreSeason: true };
    const upcomingEpisode1: Episode = { ...episode1, airDate: "2999-01-01T00:00:00.000Z" };
    const withSeason = (overrides: Partial<Season>) =>
      vi.spyOn(queries, "useShowTree").mockReturnValue({
        data: { ...showTree, seasons: [{ ...season, ...overrides }] },
        isLoading: false,
      } as any);

    it("is rankable from the start date until episode 1 airs", async () => {
      withSeason({ startDate: "2020-01-01T00:00:00.000Z", episodes: [preSeasonEpisode, upcomingEpisode1] });
      const user = userEvent.setup();
      renderPage();

      expect(screen.getByTestId("active-0")).toHaveTextContent("inactive");
      // Episode 1 hasn't aired, so it has no column yet.
      expect(screen.queryByTestId("episode-1")).not.toBeInTheDocument();

      await user.click(screen.getByText("activate-0"));
      expect(screen.getByRole("button", { name: "Remove Pre-season" })).toBeInTheDocument();
    });

    it("locks once episode 1 has aired", () => {
      withSeason({ startDate: "2019-01-01T00:00:00.000Z", episodes: [preSeasonEpisode, episode1] });
      renderPage();

      expect(screen.queryByTestId("episode-0")).not.toBeInTheDocument();
      expect(screen.getByText("Pre")).toBeInTheDocument();
      expect(screen.getByTestId("active-1")).toHaveTextContent("inactive");
    });

    it("has no Winner column on a Traitors show, saying why", async () => {
      vi.spyOn(queries, "useShowTree").mockReturnValue({
        data: { ...showTree, format: "TRAITORS", seasons: [{ ...season, startDate: "2020-01-01T00:00:00.000Z", episodes: [preSeasonEpisode, upcomingEpisode1] }] },
        isLoading: false,
      } as any);
      const user = userEvent.setup();
      renderPage();
      // Favorite keeps it.
      expect(screen.getByTestId("active-0")).toBeInTheDocument();
      await user.click(screen.getByText("Winner"));
      expect(screen.queryByTestId("active-0")).not.toBeInTheDocument();
      expect(screen.getByText("Winner rankings open once the season starts and the Traitors are revealed.")).toBeInTheDocument();
    });

    it("keeps the Winner column on other shows", async () => {
      withSeason({ startDate: "2020-01-01T00:00:00.000Z", episodes: [preSeasonEpisode, upcomingEpisode1] });
      const user = userEvent.setup();
      renderPage();
      await user.click(screen.getByText("Winner"));
      expect(screen.getByTestId("active-0")).toBeInTheDocument();
    });

    it("isn't shown before its start date, or without one", () => {
      withSeason({ startDate: "2999-01-01T00:00:00.000Z", episodes: [preSeasonEpisode, upcomingEpisode1] });
      const { unmount } = renderPage();
      expect(screen.queryByTestId("episode-0")).not.toBeInTheDocument();
      unmount();

      withSeason({ startDate: null, episodes: [preSeasonEpisode, upcomingEpisode1] });
      renderPage();
      expect(screen.queryByTestId("episode-0")).not.toBeInTheDocument();
    });

    it("seeds episode 1 from the submitted pre-season ranking", async () => {
      withSeason({ startDate: "2019-01-01T00:00:00.000Z", episodes: [preSeasonEpisode, episode1] });
      const preSeasonRanking: Ranking = {
        id: "r0",
        userId: "u1",
        episodeId: "pre",
        type: "FAVORITE",
        contestantIds: ["c2", "c1"],
        episode: { ...preSeasonEpisode },
      };
      vi.spyOn(queries, "useUserRankings").mockReturnValue({ data: [preSeasonRanking], isLoading: false } as any);
      const user = userEvent.setup();
      renderPage();

      await user.click(screen.getByText("activate-1"));
      expect(screen.getByTestId("order-1")).toHaveTextContent("c2,c1");
    });
  });
});
