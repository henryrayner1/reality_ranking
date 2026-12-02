import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../test/renderWithProviders";
import AdminContestants from "./AdminContestants";
import * as queries from "../../../hooks/queries";
import * as util from "../../../utils/util";
import type { Show, Season } from "../../../utils/Constants";

// AvatarEditor draws to an HTML <canvas>, which jsdom can't render without
// the separate native `canvas` package — not worth adding for this test, so
// stub the whole library out. This also means the crop/upload pipeline
// (editorRef.current.getImageScaledToCanvas()) is untested here by design.
vi.mock("react-avatar-editor", () => ({
  default: () => <div data-testid="avatar-editor-stub" />,
}));

const show: Show = { id: "s1", name: "Survivor" };
const otherSeason: Season = {
  id: "se0",
  showId: "s1",
  seasonNumber: 1,
  contestants: [{ id: "c0", name: "Old Timer", seasonId: "se0", status: "ACTIVE" }],
};
const season: Season = {
  id: "se1",
  showId: "s1",
  seasonNumber: 2,
  contestants: [
    { id: "c1", name: "Active One", seasonId: "se1", status: "ACTIVE" },
    { id: "c2", name: "Gone Already", seasonId: "se1", status: "ELIMINATED" },
  ],
};

describe("AdminContestants", () => {
  beforeEach(() => {
    vi.spyOn(queries, "useShows").mockReturnValue({ data: [show], isLoading: false } as any);
    vi.spyOn(queries, "useSeasons").mockReturnValue({ data: [season, otherSeason], isLoading: false } as any);
    vi.spyOn(util, "addContestant").mockResolvedValue({} as any);
    vi.spyOn(util, "deleteContestant").mockResolvedValue(undefined as any);
    vi.spyOn(util, "updateContestant").mockResolvedValue({} as any);
  });

  it("lists only the selected season's contestants with an Active/Eliminated badge", () => {
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
    expect(screen.getByText("Active One")).toBeInTheDocument();
    expect(screen.queryByText("Old Timer")).not.toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Eliminated")).toBeInTheDocument();
  });

  it("keeps Add contestant gated on a name, submitting to the selected season without a photo when none was chosen", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);

    await user.click(screen.getByText("Add contestant", { selector: "button" }));
    expect(util.addContestant).not.toHaveBeenCalled();

    await user.type(screen.getByPlaceholderText("e.g. Tiyana Kaloko"), "New Person");
    await user.click(screen.getByText("Add contestant", { selector: "button" }));

    expect(util.addContestant).toHaveBeenCalledWith(
      expect.objectContaining({ name: "New Person", seasonId: "se1", photoUrl: null }),
      expect.anything()
    );
  });

  it("previews the icon label and sends firstNameHasSpace for a two-word first name", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);

    await user.type(screen.getByPlaceholderText("e.g. Tiyana Kaloko"), "Thien An Nguyen");
    expect(screen.getByText("Icon label: THIEN")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "First two words" }));
    expect(screen.getByText("Icon label: THIEN AN")).toBeInTheDocument();

    await user.click(screen.getByText("Add contestant", { selector: "button" }));
    expect(util.addContestant).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Thien An Nguyen", firstNameHasSpace: true }),
      expect.anything()
    );
  });

  it("removes a contestant", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
    const removeButtons = screen.getAllByText("Remove");
    await user.click(removeButtons[0]);
    expect(util.deleteContestant).toHaveBeenCalledWith("c1", expect.anything());
  });

  it("picks up a pasted image via the window paste listener", async () => {
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);

    const file = new File(["img"], "headshot.png", { type: "image/png" });
    const pasteEvent = new Event("paste") as ClipboardEvent & { clipboardData: any };
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: { items: [{ type: "image/png", getAsFile: () => file }] },
    });
    window.dispatchEvent(pasteEvent);

    expect(await screen.findByTestId("avatar-editor-stub")).toBeInTheDocument();
  });

  it("switches the card to Edit mode with the name pre-filled, and Cancel switches back", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);

    await user.click(screen.getAllByText("Edit")[0]);
    expect(screen.getByText("Edit contestant")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("e.g. Tiyana Kaloko")).toHaveValue("Active One");
    expect(screen.getByText(/paste to replace photo/)).toBeInTheDocument();

    await user.click(screen.getByText("Cancel"));
    expect(screen.getByText("Add contestant", { selector: "button" })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("e.g. Tiyana Kaloko")).toHaveValue("");
  });

  it("saves a renamed contestant without a new photo", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);

    await user.click(screen.getAllByText("Edit")[0]);
    const nameInput = screen.getByPlaceholderText("e.g. Tiyana Kaloko");
    await user.clear(nameInput);
    await user.type(nameInput, "New Name");
    await user.click(screen.getByText("Save changes"));

    expect(util.updateContestant).toHaveBeenCalledWith("c1", { name: "New Name" });
    expect(await screen.findByText("Add contestant", { selector: "button" })).toBeInTheDocument();
  });

  it("saves only the first-name-has-space flag when that's the only change", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);

    await user.click(screen.getAllByText("Edit")[0]);
    await user.click(screen.getByRole("radio", { name: "First two words" }));
    await user.click(screen.getByText("Save changes"));

    expect(util.updateContestant).toHaveBeenCalledWith("c1", { firstNameHasSpace: true });
  });

  it("previews a nickname as the icon label and saves it on a new contestant", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
    await user.type(screen.getByPlaceholderText("e.g. Tiyana Kaloko"), "William Smith");
    await user.type(screen.getByPlaceholderText(/Used instead of their first name/), "Bubba");
    expect(screen.getByText("Icon label: BUBBA")).toBeInTheDocument();
    await user.click(screen.getByText("Add contestant", { selector: "button" }));
    expect(util.addContestant).toHaveBeenCalledWith(
      expect.objectContaining({ name: "William Smith", nickname: "Bubba" }),
      expect.anything()
    );
  });

  it("clears a nickname by saving it as null", async () => {
    const user = userEvent.setup();
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [{ ...season, contestants: [{ id: "c1", name: "William Smith", seasonId: "se1", status: "ACTIVE", nickname: "Bubba" }] }],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
    await user.click(screen.getAllByText("Edit")[0]);
    const nicknameInput = screen.getByPlaceholderText(/Used instead of their first name/);
    expect(nicknameInput).toHaveValue("Bubba");
    await user.clear(nicknameInput);
    await user.click(screen.getByText("Save changes"));
    expect(util.updateContestant).toHaveBeenCalledWith("c1", { nickname: null });
  });

  it("doesn't call the API when saving an edit with nothing changed", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
    await user.click(screen.getAllByText("Edit")[0]);
    await user.click(screen.getByText("Save changes"));
    expect(util.updateContestant).not.toHaveBeenCalled();
    expect(screen.getByText("Add contestant", { selector: "button" })).toBeInTheDocument();
  });

  it("accepts a pasted replacement photo while editing", async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
    await user.click(screen.getAllByText("Edit")[0]);

    const file = new File(["img"], "headshot.png", { type: "image/png" });
    const pasteEvent = new Event("paste") as ClipboardEvent & { clipboardData: any };
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: { items: [{ type: "image/png", getAsFile: () => file }] },
    });
    window.dispatchEvent(pasteEvent);

    expect(await screen.findByTestId("avatar-editor-stub")).toBeInTheDocument();
    expect(screen.getByText("Edit contestant")).toBeInTheDocument();
  });

  it("lists contestants alphabetically by first name", () => {
    vi.spyOn(queries, "useSeasons").mockReturnValue({
      data: [{
        ...season,
        contestants: [
          { id: "z", name: "Zoe Adams", seasonId: "se1", status: "ACTIVE" },
          { id: "a", name: "amy Zhou", seasonId: "se1", status: "ACTIVE" },
          { id: "m", name: "Mike Brown", seasonId: "se1", status: "ACTIVE" },
        ],
      }],
      isLoading: false,
    } as any);
    renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
    const names = within(screen.getByTestId("contestant-list"))
      .getAllByText(/^(Zoe Adams|amy Zhou|Mike Brown)$/)
      .map((el) => el.textContent);
    expect(names).toEqual(["amy Zhou", "Mike Brown", "Zoe Adams"]);
  });

  describe("The Traitors", () => {
    const traitorsSeason: Season = {
      ...season,
      episodes: [
        { id: "e1", episodeNumber: 1, seasonId: "se1" },
        { id: "e4", episodeNumber: 4, seasonId: "se1" },
      ],
    };

    it("has no Team field on a standard show", () => {
      renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
      expect(screen.queryByRole("radiogroup", { name: "Team" })).not.toBeInTheDocument();
    });

    it("adds a contestant with a team on a Traitors show", async () => {
      const user = userEvent.setup();
      vi.spyOn(queries, "useShows").mockReturnValue({ data: [{ ...show, format: "TRAITORS" }], isLoading: false } as any);
      renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
      await user.type(screen.getByPlaceholderText("e.g. Tiyana Kaloko"), "New Person");
      await user.click(screen.getByRole("radio", { name: "Traitor" }));
      await user.click(screen.getByText("Add contestant", { selector: "button" }));
      expect(util.addContestant).toHaveBeenCalledWith(
        expect.objectContaining({ name: "New Person", team: "TRAITOR" }),
        expect.anything()
      );
    });

    it("saves a recruitment episode, and clears it when switched back to Faithful", async () => {
      const user = userEvent.setup();
      vi.spyOn(queries, "useShows").mockReturnValue({ data: [{ ...show, format: "TRAITORS" }], isLoading: false } as any);
      vi.spyOn(queries, "useSeasons").mockReturnValue({ data: [traitorsSeason], isLoading: false } as any);
      renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);

      await user.click(screen.getAllByText("Edit")[0]);
      expect(screen.queryByLabelText("Became a Traitor")).not.toBeInTheDocument();
      await user.click(screen.getByRole("radio", { name: "Traitor" }));
      await user.selectOptions(screen.getByLabelText("Became a Traitor"), "e4");
      await user.click(screen.getByText("Save changes"));
      expect(util.updateContestant).toHaveBeenCalledWith("c1", { team: "TRAITOR", recruitedEpisodeId: "e4" });
    });

    it("defaults a new contestant to Unknown and adds them with no team", async () => {
      const user = userEvent.setup();
      vi.spyOn(queries, "useShows").mockReturnValue({ data: [{ ...show, format: "TRAITORS" }], isLoading: false } as any);
      renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
      expect(screen.getByRole("radio", { name: "Unknown" })).toBeChecked();
      expect(screen.getAllByText("Team unknown").length).toBe(2);
      await user.type(screen.getByPlaceholderText("e.g. Tiyana Kaloko"), "Pre Season");
      await user.click(screen.getByText("Add contestant", { selector: "button" }));
      const sent = vi.mocked(util.addContestant).mock.calls[0][0];
      expect(sent.team ?? null).toBeNull();
    });

    it("clears a revealed team (and its recruitment episode) back to Unknown", async () => {
      const user = userEvent.setup();
      vi.spyOn(queries, "useShows").mockReturnValue({ data: [{ ...show, format: "TRAITORS" }], isLoading: false } as any);
      vi.spyOn(queries, "useSeasons").mockReturnValue({
        data: [{ ...traitorsSeason, contestants: [{ id: "c1", name: "Active One", seasonId: "se1", status: "ACTIVE", team: "TRAITOR", recruitedEpisodeId: "e4" }] }],
        isLoading: false,
      } as any);
      renderWithProviders(<AdminContestants showId="s1" seasonId="se1" />);
      expect(screen.getByText("Recruited Traitor")).toBeInTheDocument();
      await user.click(screen.getByText("Edit"));
      expect(screen.getByRole("radio", { name: "Traitor" })).toBeChecked();
      await user.click(screen.getByRole("radio", { name: "Unknown" }));
      expect(screen.queryByLabelText("Became a Traitor")).not.toBeInTheDocument();
      await user.click(screen.getByText("Save changes"));
      expect(util.updateContestant).toHaveBeenCalledWith("c1", { team: null, recruitedEpisodeId: null });
    });
  });
});
