import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../../../test/renderWithProviders";
import AdminEpisodeEdit from "./AdminEpisodeEdit";
import * as util from "../../../utils/util";
import type { Episode, Show } from "../../../utils/Constants";

const show: Show = { id: "s1", name: "Survivor", rankingMode: "EPISODE", episodeLengthMinutes: 90 };
const episode: Episode = { id: "e3", episodeNumber: 3, seasonId: "se1", airDate: "2026-03-01T01:00:00.000Z" };

const renderEdit = (ep: Episode = episode) => {
  const onClose = vi.fn();
  renderWithProviders(<AdminEpisodeEdit episode={ep} show={show} onClose={onClose} />);
  return onClose;
};

describe("AdminEpisodeEdit", () => {
  beforeEach(() => {
    vi.spyOn(util, "updateEpisode").mockResolvedValue({} as any);
  });

  it("starts on the show's default length, with nothing to save", () => {
    renderEdit();
    expect(screen.getByRole("radio", { name: "Show default" })).toBeChecked();
    expect(screen.getByText("90 minutes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("saves a custom length on its own", async () => {
    const user = userEvent.setup();
    const onClose = renderEdit();
    await user.click(screen.getByRole("radio", { name: "Custom" }));
    const input = screen.getByRole("spinbutton", { name: "Length in minutes" });
    await user.clear(input);
    await user.type(input, "120");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(util.updateEpisode).toHaveBeenCalledWith("e3", { lengthMinutes: 120 });
    expect(onClose).toHaveBeenCalled();
  });

  it("goes back to the show's default with lengthMinutes: null", async () => {
    const user = userEvent.setup();
    renderEdit({ ...episode, lengthMinutes: 120 });
    expect(screen.getByRole("radio", { name: "Custom" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Show default" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(util.updateEpisode).toHaveBeenCalledWith("e3", { lengthMinutes: null });
  });

  it("sends only the air time when only that changed", async () => {
    const user = userEvent.setup();
    renderEdit();
    const input = screen.getByLabelText("Air date and time");
    await user.clear(input);
    await user.type(input, "2026-03-02T21:30");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(util.updateEpisode).toHaveBeenCalledWith("e3", { airDate: new Date("2026-03-02T21:30").toISOString() });
  });

  it("refuses a length out of range", async () => {
    const user = userEvent.setup();
    renderEdit();
    await user.click(screen.getByRole("radio", { name: "Custom" }));
    const input = screen.getByRole("spinbutton", { name: "Length in minutes" });
    await user.clear(input);
    await user.type(input, "0");
    expect(screen.getByText(/whole number of minutes from 1 to 600/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("shows the server's reason when a save is refused", async () => {
    const user = userEvent.setup();
    vi.spyOn(util, "updateEpisode").mockRejectedValue(new Error("Episode 3 must air after episode 2"));
    const onClose = renderEdit();
    await user.click(screen.getByRole("radio", { name: "Custom" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Episode 3 must air after episode 2");
    expect(onClose).not.toHaveBeenCalled();
  });
});
