import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../test/renderWithProviders";
import AdminEpisodes from "./AdminEpisodes";
import * as queries from "../../../hooks/queries";
import * as util from "../../../utils/util";
import type { Show, Season } from "../../../utils/Constants";

const episodeShow: Show = { id: "s1", name: "Survivor", rankingMode: "EPISODE" };
const dailyShow: Show = { id: "s2", name: "Big Brother", rankingMode: "DAILY" };
const makeSeasons = (episodes: Season["episodes"] = []): Season[] => [
  { id: "se1", showId: "s1", contestants: [], seasonNumber: 2, episodes },
  {
    id: "se0", showId: "s1", contestants: [], seasonNumber: 1,
    episodes: [{ id: "old", episodeNumber: 9, seasonId: "se0", airDate: "2025-01-01T20:00:00.000Z" }],
  },
];

describe("AdminEpisodes", () => {
  beforeEach(() => {
    vi.spyOn(util, "addEpisode").mockResolvedValue({} as any);
    vi.spyOn(util, "deleteEpisode").mockResolvedValue(undefined as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: makeSeasons(), isLoading: false } as any);
  });

  it("shows the auto-generated message (no manual form) for a DAILY show", () => {
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [dailyShow], isLoading: false } as any);
    renderWithProviders(<AdminEpisodes showId="s2" seasonId="se1" />);
    expect(screen.getByText(/created automatically each day/)).toBeInTheDocument();
    expect(screen.queryByText("Add episode", { selector: "button" })).not.toBeInTheDocument();
  });

  it("keeps the create button disabled until an air date is set", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);

    const addButton = screen.getByText("Add episode", { selector: "button" });
    expect(addButton).toBeDisabled();

    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    await user.type(dateInput, "2026-02-01");
    expect(addButton).not.toBeDisabled();
  });

  it("submits a new episode for the selected season, combining date and time", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);

    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    await user.type(dateInput, "2026-02-01");
    await user.click(screen.getByText("Add episode", { selector: "button" }));

    expect(util.addEpisode).toHaveBeenCalledWith(
      expect.objectContaining({ seasonId: "se1", airDate: expect.any(String) })
    );
  });

  it("leaves the length to the show's default unless it's changed", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [{ ...episodeShow, episodeLengthMinutes: 90 }], isLoading: false } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);

    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    const length = screen.getByRole("spinbutton", { name: "Length in minutes" });
    expect(length).toHaveValue(90);
    await user.type(dateInput, "2026-02-01");
    await user.click(screen.getByText("Add episode", { selector: "button" }));
    expect((util.addEpisode as any).mock.calls[0][0]).not.toHaveProperty("lengthMinutes");

    await user.type(dateInput, "2026-02-08");
    await user.clear(length);
    await user.type(length, "120");
    expect(screen.getByText(/Custom: the show's default is 90 minutes/)).toBeInTheDocument();
    await user.click(screen.getByText("Add episode", { selector: "button" }));
    expect(util.addEpisode).toHaveBeenLastCalledWith(expect.objectContaining({ lengthMinutes: 120 }));
  });

  it("won't add an episode with a length out of range", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);
    await user.type(document.querySelector('input[type="date"]') as HTMLInputElement, "2026-02-01");
    const length = screen.getByRole("spinbutton", { name: "Length in minutes" });
    await user.clear(length);
    await user.type(length, "0");
    expect(screen.getByText("Add episode", { selector: "button" })).toBeDisabled();
  });

  it("lists only the selected season's episodes, with formatted air dates", () => {
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: makeSeasons([{ id: "e1", episodeNumber: 1, seasonId: "se1", airDate: "2026-02-01T20:00:00.000Z" }]),
      isLoading: false,
    } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);
    expect(screen.getByText(/Season 2 · Feb 1, 2026/)).toBeInTheDocument();
    expect(screen.queryByText("Episode 9")).not.toBeInTheDocument();
  });

  it("marks an episode as the finale and shows which one is", async () => {
    const user = userEvent.setup();
    vi.spyOn(util, "setEpisodeFinale").mockResolvedValue({} as any);
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: makeSeasons([
        { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: "2026-01-01T20:00:00.000Z" },
        { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: "2026-01-08T20:00:00.000Z", isFinale: true },
      ]),
      isLoading: false,
    } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);

    expect(screen.getAllByText("Finale")).toHaveLength(1);
    expect(screen.getByText("Unmark finale")).toBeInTheDocument();

    await user.click(screen.getByText("Mark finale"));
    expect(util.setEpisodeFinale).toHaveBeenCalledWith("e1", true);
  });

  it("sets how many contestants leave an episode (not shown for the finale)", async () => {
    const user = userEvent.setup();
    vi.spyOn(util, "setEpisodeEliminationCount").mockResolvedValue({} as any);
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: makeSeasons([
        { id: "e1", episodeNumber: 1, seasonId: "se1", airDate: "2026-01-01T20:00:00.000Z" },
        { id: "e2", episodeNumber: 2, seasonId: "se1", airDate: "2026-01-08T20:00:00.000Z", isFinale: true },
      ]),
      isLoading: false,
    } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);

    const select = screen.getByLabelText("Eliminations in episode 1");
    expect(select).toHaveValue("1");
    expect(screen.queryByLabelText("Eliminations in episode 2")).not.toBeInTheDocument();
    await user.selectOptions(select, "2");
    expect(util.setEpisodeEliminationCount).toHaveBeenCalledWith("e1", 2);
  });

  it("removes an episode", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: makeSeasons([{ id: "e1", episodeNumber: 1, seasonId: "se1", airDate: "2026-02-01T20:00:00.000Z" }]),
      isLoading: false,
    } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);
    await user.click(screen.getByText("Remove"));
    expect(util.deleteEpisode).toHaveBeenCalledWith("e1");
  });

  it("blocks adding an episode that airs after the season's end date", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    const seasons = makeSeasons();
    seasons[0] = { ...seasons[0], endDate: "2999-02-01T12:00:00.000Z" };
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: seasons, isLoading: false } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);

    const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
    await user.type(dateInput, "2999-03-01");
    expect(screen.getByText("Add episode", { selector: "button" })).toBeDisabled();
    expect(screen.getByText(/after the season's end date/)).toBeInTheDocument();
  });

  it("blocks adding any episode once the season has ended", () => {
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [episodeShow], isLoading: false } as any);
    const seasons = makeSeasons();
    seasons[0] = { ...seasons[0], endDate: "2020-01-01T00:00:00.000Z" };
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: seasons, isLoading: false } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);
    expect(screen.getByText(/season has ended/)).toBeInTheDocument();
    expect(screen.getByText("Add episode", { selector: "button" })).toBeDisabled();
  });

  it("sets murders and banishments separately on a Traitors show", async () => {
    const user = userEvent.setup();
    vi.spyOn(util, "setEpisodeMurderBanishCounts").mockResolvedValue({} as any);
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [{ ...episodeShow, format: "TRAITORS" }], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: makeSeasons([{ id: "e1", episodeNumber: 1, seasonId: "se1", airDate: "2030-01-01T20:00:00.000Z", eliminationCount: 2, murderCount: 1 }]),
      isLoading: false,
    } as any);
    renderWithProviders(<AdminEpisodes showId="s1" seasonId="se1" />);
    expect(screen.queryByLabelText("Eliminations in episode 1")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Murders in episode 1")).toHaveValue("1");
    await user.selectOptions(screen.getByLabelText("Banishments in episode 1"), "2");
    expect(util.setEpisodeMurderBanishCounts).toHaveBeenCalledWith("e1", 1, 2);
  });
});
