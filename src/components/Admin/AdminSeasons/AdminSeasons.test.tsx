import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../test/renderWithProviders";
import AdminSeasons from "./AdminSeasons";
import * as queries from "../../../hooks/queries";
import * as util from "../../../utils/util";
import type { Show, Season } from "../../../utils/Constants";

const mockNavigate = vi.fn();
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router-dom")>();
  return { ...actual, useNavigate: () => mockNavigate };
});

const episodeShow: Show = { id: "s1", name: "Survivor", rankingMode: "EPISODE", currentSeasonId: "se1" };
const dailyShow: Show = { id: "s2", name: "Big Brother", rankingMode: "DAILY" };

const makeSeason = (overrides: Partial<Season> = {}): Season => ({
  id: "se1",
  showId: "s1",
  contestants: [],
  seasonNumber: 2,
  ...overrides,
});

describe("AdminSeasons", () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    vi.spyOn(util, "addSeason").mockResolvedValue({} as any);
    vi.spyOn(util, "deleteSeason").mockResolvedValue(undefined as any);
    vi.spyOn(util, "updateSeasonPremiereDate").mockResolvedValue({} as any);
    vi.spyOn(util, "changeCurrentSeason").mockResolvedValue({} as any);
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("navigates to the picked season number", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [makeSeason({ id: "se1", seasonNumber: 2 }), makeSeason({ id: "se0", seasonNumber: 1 })],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);
    await user.selectOptions(screen.getByLabelText("Season"), "se0");
    expect(mockNavigate).toHaveBeenCalledWith("/admin/survivor/1");
  });

  it("doesn't show a premiere date field for an EPISODE-mode show", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: [makeSeason()], isLoading: false } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);
    expect(document.querySelector('input[type="date"]')).toBeNull();
    await user.click(screen.getByText("+ New season"));
    expect(screen.queryByText("Premiere date")).not.toBeInTheDocument();
  });

  it("shows the selected DAILY season's premiere date and updates it", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [dailyShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [makeSeason({ showId: "s2", premiereDate: "2026-01-05T05:00:00.000Z" })],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminSeasons showId="s2" seasonId="se1" />);
    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    expect(dateInput.value).toBe("2026-01-05");

    await user.click(screen.getByText("+ New season"));
    expect(screen.getByText("Premiere date")).toBeInTheDocument();
  });

  it("adds a new season from the modal and selects it", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: [], isLoading: false } as any);
    renderWithProviders(<AdminSeasons showId="s1" />);

    await user.click(screen.getByText("+ New season"));
    await user.type(screen.getByPlaceholderText("47"), "3");
    await user.click(screen.getByText("Add season"));

    expect(util.addSeason).toHaveBeenCalledWith(
      expect.objectContaining({ showId: "s1", seasonNumber: 3 }),
      expect.anything()
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/admin/survivor/3"));
  });

  it("makes a non-current season the current one", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [
        makeSeason({ id: "se1", seasonNumber: 2 }),
        makeSeason({ id: "se3", seasonNumber: 3 }),
      ],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se3" />);

    await user.click(screen.getByText("Make current"));

    expect(window.confirm).toHaveBeenCalled();
    await waitFor(() => expect(util.changeCurrentSeason).toHaveBeenCalledWith("s1", "se3"));
  });

  it("has no Make current button on the current season", () => {
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: [makeSeason()], isLoading: false } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);
    expect(screen.queryByText("Make current")).not.toBeInTheDocument();
  });

  it("makes a new season current by default only when it's the highest number", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: [makeSeason({ seasonNumber: 2 })], isLoading: false } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);

    await user.click(screen.getByText("+ New season"));
    const toggle = screen.getByRole("switch", { name: "Make this the current season" });
    await user.type(screen.getByPlaceholderText("47"), "1");
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.clear(screen.getByPlaceholderText("47"));
    await user.type(screen.getByPlaceholderText("47"), "3");
    expect(toggle).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByText("Add season"));
    expect(util.addSeason).toHaveBeenCalledWith(
      expect.objectContaining({ showId: "s1", seasonNumber: 3, makeCurrent: true }),
      expect.anything()
    );
  });

  it("lets the admin opt a new season out of becoming current", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: [makeSeason({ seasonNumber: 2 })], isLoading: false } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);

    await user.click(screen.getByText("+ New season"));
    await user.type(screen.getByPlaceholderText("47"), "3");
    await user.click(screen.getByRole("switch", { name: "Make this the current season" }));
    await user.click(screen.getByText("Add season"));
    expect(util.addSeason).toHaveBeenCalledWith(
      expect.objectContaining({ seasonNumber: 3, makeCurrent: false }),
      expect.anything()
    );
  });

  // The backend moves the show to its highest-numbered remaining season.
  it("deletes the current season and drops the season from the URL", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [
        makeSeason({ id: "se1", seasonNumber: 2 }),
        makeSeason({ id: "se0", seasonNumber: 1 }),
      ],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);

    await user.click(screen.getByRole("button", { name: "Delete season" }));

    expect(util.deleteSeason).toHaveBeenCalledWith("se1");
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/admin/survivor"));
    expect(util.changeCurrentSeason).not.toHaveBeenCalled();
  });

  it("saves and clears the season end date/time", async () => {
    const user = userEvent.setup();
    vi.spyOn(util, "updateSeasonEndDate").mockResolvedValue({} as any);
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [makeSeason({ endDate: "2999-06-01T01:00:00.000Z" })],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);
    expect(screen.getByText(/Rankings close/)).toBeInTheDocument();

    const input = screen.getByLabelText("Season end date and time");
    await user.clear(input);
    await user.type(input, "2999-07-04T21:30");
    await user.click(screen.getByRole("button", { name: "Save end date" }));
    expect(util.updateSeasonEndDate).toHaveBeenCalledWith("se1", new Date("2999-07-04T21:30").toISOString());

    await user.click(screen.getByRole("button", { name: "Clear end date" }));
    expect(util.updateSeasonEndDate).toHaveBeenCalledWith("se1", null);
  });

  it("saves and clears the pre-season start date/time", async () => {
    const user = userEvent.setup();
    vi.spyOn(util, "updateSeasonStartDate").mockResolvedValue({} as any);
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [makeSeason({ startDate: "2999-05-01T01:00:00.000Z" })],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);
    expect(screen.getByText(/Pre-season ranking opens/)).toBeInTheDocument();

    const input = screen.getByLabelText("Pre-season ranking opens at");
    await user.clear(input);
    await user.type(input, "2999-05-10T12:00");
    await user.click(screen.getByRole("button", { name: "Save pre-season start" }));
    expect(util.updateSeasonStartDate).toHaveBeenCalledWith("se1", new Date("2999-05-10T12:00").toISOString());

    await user.click(screen.getByRole("button", { name: "Clear pre-season start" }));
    expect(util.updateSeasonStartDate).toHaveBeenCalledWith("se1", null);
  });

  it("says when the pre-season is open and when it locks", () => {
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [makeSeason({ startDate: "2020-01-01T00:00:00.000Z", episodes: [{ id: "e1", episodeNumber: 1, seasonId: "se1", airDate: "2999-01-01T00:00:00.000Z" }] })],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);
    expect(screen.getByText(/Pre-season ranking open — locks/)).toBeInTheDocument();
  });

  it("sets how many Traitors to pick pre-season, on Traitors shows only", async () => {
    const user = userEvent.setup();
    vi.spyOn(util, "setEpisodeEliminationCount").mockResolvedValue({} as any);
    const withPre = makeSeason({
      startDate: "2999-05-01T01:00:00.000Z",
      episodes: [{ id: "pre", episodeNumber: 0, seasonId: "se1", isPreSeason: true, eliminationCount: 1 }],
    });
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: [withPre], isLoading: false } as any);
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    const { unmount } = renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);
    expect(screen.queryByLabelText("Traitors to pick")).not.toBeInTheDocument();
    unmount();

    vi.spyOn(queries, "useShows").mockReturnValue({ data: [{ ...episodeShow, format: "TRAITORS" }], isLoading: false } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);
    await user.selectOptions(screen.getByLabelText("Traitors to pick"), "3");
    expect(util.setEpisodeEliminationCount).toHaveBeenCalledWith("pre", 3);
  });

  it("shows an Ended badge once the end date has passed", () => {
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [makeSeason({ endDate: "2020-01-01T00:00:00.000Z" })],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminSeasons showId="s1" seasonId="se1" />);
    expect(screen.getByText("Ended")).toBeInTheDocument();
    expect(screen.getByText(/rankings closed/)).toBeInTheDocument();
  });
});
