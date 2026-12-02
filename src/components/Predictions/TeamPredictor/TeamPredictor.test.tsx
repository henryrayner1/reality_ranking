import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import TeamPredictor from "./TeamPredictor";
import type { Contestant, Season } from "../../../utils/Constants";

const contestants: Contestant[] = [
  { id: "a", name: "Alan Faithful", seasonId: "se1", team: "FAITHFUL" },
  { id: "b", name: "Bea Faithful", seasonId: "se1", team: "FAITHFUL" },
  { id: "t", name: "Tina Traitor", seasonId: "se1", team: "TRAITOR" },
  // Recruited in episode 4, so a Traitor by the episode 9 finale.
  { id: "r", name: "Rob Recruit", seasonId: "se1", team: "TRAITOR", recruitedEpisodeId: "e4" },
  { id: "u", name: "Uma Unknown", seasonId: "se1" },
];
const season = {
  id: "se1", showId: "s1", seasonNumber: 1, contestants,
  episodes: [{ id: "e4", episodeNumber: 4, seasonId: "se1" }],
} as Season;

const renderPredictor = (props: Partial<React.ComponentProps<typeof TeamPredictor>> = {}) => {
  const onSubmit = vi.fn();
  render(
    <TeamPredictor
      contestants={contestants}
      season={season}
      episodeNumber={9}
      initialTeam={null}
      hasSaved={false}
      isSaving={false}
      onSubmit={onSubmit}
      {...props}
    />
  );
  return onSubmit;
};

describe("TeamPredictor", () => {
  it("lists each team's players still in, counting recruits as Traitors", () => {
    renderPredictor();
    const faithfuls = screen.getByRole("button", { name: /Faithfuls/ });
    const traitors = screen.getByRole("button", { name: /Traitors/ });
    expect(within(faithfuls).getByText("2 still in")).toBeInTheDocument();
    expect(within(faithfuls).getByText("Alan")).toBeInTheDocument();
    expect(within(traitors).getByText("2 still in")).toBeInTheDocument();
    expect(within(traitors).getByText("Rob")).toBeInTheDocument();
    expect(screen.getByText("1 contestant's team hasn't been set yet.")).toBeInTheDocument();
  });

  it("submits the picked team once one is chosen", async () => {
    const user = userEvent.setup();
    const onSubmit = renderPredictor();
    const submit = screen.getByRole("button", { name: "Submit Prediction" });
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /Traitors/ }));
    expect(screen.getByRole("button", { name: /Traitors/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(submit);
    expect(onSubmit).toHaveBeenCalledWith("TRAITOR");
  });

  it("shows a saved pick as a summary, and Update/Cancel return to it", async () => {
    const user = userEvent.setup();
    const onSubmit = renderPredictor({ initialTeam: "FAITHFUL", hasSaved: true });
    expect(screen.getByText(/You have predicted the/)).toHaveTextContent("You have predicted the Faithfuls will win the season.");
    await user.click(screen.getByRole("button", { name: "Update Prediction" }));
    // Saving the same team again is pointless, so Save waits for a change.
    expect(screen.getByRole("button", { name: "Save Prediction" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /Traitors/ }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText(/You have predicted the/)).toHaveTextContent("Faithfuls");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
