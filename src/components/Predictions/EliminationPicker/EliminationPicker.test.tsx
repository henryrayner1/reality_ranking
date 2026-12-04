import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EliminationPicker from "./EliminationPicker";
import type { Contestant, Season } from "../../../utils/Constants";

const contestants: Contestant[] = [
  { id: "a", name: "Alice Smith", seasonId: "se1" },
  { id: "b", name: "Bob Jones", seasonId: "se1" },
  { id: "c", name: "Cara Lee", seasonId: "se1" },
];
const season = { id: "se1", showId: "s1", seasonNumber: 1, contestants } as Season;

const renderPicker = (props: Partial<React.ComponentProps<typeof EliminationPicker>> = {}) => {
  const onSubmit = vi.fn();
  render(
    <EliminationPicker
      contestants={contestants}
      count={1}
      initialPicks={[]}
      season={season}
      hasSaved={false}
      isSaving={false}
      onSubmit={onSubmit}
      {...props}
    />
  );
  return onSubmit;
};

const option = (name: string) => screen.getByRole("button", { name });

describe("EliminationPicker", () => {
  it("swaps the pick when only one contestant leaves", async () => {
    const user = userEvent.setup();
    const onSubmit = renderPicker();
    expect(screen.getByRole("button", { name: "Submit Prediction" })).toBeDisabled();
    await user.click(option("Alice Smith"));
    await user.click(option("Bob Jones"));
    expect(option("Alice Smith")).toHaveAttribute("aria-pressed", "false");
    expect(option("Bob Jones")).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Submit Prediction" }));
    expect(onSubmit).toHaveBeenCalledWith(["b"]);
  });

  it("requires exactly N picks and ignores clicks past the limit", async () => {
    const user = userEvent.setup();
    const onSubmit = renderPicker({ count: 2 });
    await user.click(option("Alice Smith"));
    expect(screen.getByRole("button", { name: "Submit Prediction" })).toBeDisabled();
    await user.click(option("Bob Jones"));
    await user.click(option("Cara Lee"));
    expect(option("Cara Lee")).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "Submit Prediction" }));
    expect(onSubmit).toHaveBeenCalledWith(["a", "b"]);
  });

  it("shows a saved prediction as a summary with an enabled Update button", () => {
    renderPicker({ initialPicks: ["c"], hasSaved: true });
    expect(screen.getByText(/You have predicted/)).toHaveTextContent("You have predicted Cara will go home this episode.");
    expect(screen.queryByRole("group", { name: "Contestants" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update Prediction" })).toBeEnabled();
  });

  it("names every pick in the summary of a multi-elimination prediction", () => {
    renderPicker({ count: 2, initialPicks: ["a", "c"], hasSaved: true });
    expect(screen.getByText(/You have predicted/)).toHaveTextContent("Alice and Cara will go home");
  });

  describe("when a saved pick has since left the competition", () => {
    // Dan is on the season but no longer among those still in (his
    // elimination was logged after the prediction was saved).
    const dan: Contestant = { id: "d", name: "Dan Brown", seasonId: "se1" };
    const seasonWithDan = { ...season, contestants: [...contestants, dan] } as Season;

    it("still names them in the summary and says the prediction can't come true", () => {
      renderPicker({ initialPicks: ["d"], hasSaved: true, season: seasonWithDan });
      expect(screen.getByText(/You have predicted/)).toHaveTextContent("You have predicted Dan will go home this episode.");
      expect(screen.getByRole("note")).toHaveTextContent("Dan has already left the competition, so this prediction can't come true.");
    });

    it("shows no notice when every pick is still in", () => {
      renderPicker({ initialPicks: ["c"], hasSaved: true, season: seasonWithDan });
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
    });

    it("frees their slot when updating a multi-elimination prediction", async () => {
      const user = userEvent.setup();
      const onSubmit = renderPicker({ count: 2, initialPicks: ["a", "d"], hasSaved: true, season: seasonWithDan });
      await user.click(screen.getByRole("button", { name: "Update Prediction" }));
      expect(option("Alice Smith")).toHaveAttribute("aria-pressed", "true");
      await user.click(option("Bob Jones"));
      expect(option("Bob Jones")).toHaveAttribute("aria-pressed", "true");
      await user.click(screen.getByRole("button", { name: "Save Prediction" }));
      expect(onSubmit).toHaveBeenCalledWith(["a", "b"]);
    });
  });

  it("reopens the picker on Update, saves only a changed pick, and Cancel restores the summary", async () => {
    const user = userEvent.setup();
    const onSubmit = renderPicker({ initialPicks: ["c"], hasSaved: true });
    await user.click(screen.getByRole("button", { name: "Update Prediction" }));
    expect(option("Cara Lee")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Save Prediction" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText(/You have predicted/)).toHaveTextContent("Cara");

    await user.click(screen.getByRole("button", { name: "Update Prediction" }));
    await user.click(option("Alice Smith"));
    await user.click(screen.getByRole("button", { name: "Save Prediction" }));
    expect(onSubmit).toHaveBeenCalledWith(["a"]);
  });

  it("has no Cancel button before the first submission", () => {
    renderPicker();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("shows a save error", () => {
    renderPicker({ error: "Predictions for this episode are closed" });
    expect(screen.getByRole("alert")).toHaveTextContent("Predictions for this episode are closed");
  });

  it("words The Traitors' pre-season picks as Traitor picks", () => {
    const { unmount } = render(
      <EliminationPicker contestants={contestants} count={2} initialPicks={[]} season={season} hasSaved={false} isSaving={false} onSubmit={vi.fn()} variant="traitors" />
    );
    expect(screen.getByText(/Who will be the Traitors\? Pick the 2 contestants you think they are\./)).toBeInTheDocument();
    unmount();
    render(
      <EliminationPicker contestants={contestants} count={2} initialPicks={["a", "c"]} season={season} hasSaved isSaving={false} onSubmit={vi.fn()} variant="traitors" />
    );
    expect(screen.getByText(/You have predicted/)).toHaveTextContent("You have predicted Alice and Cara will be the Traitors.");
  });

  describe("The Traitors' murder and banishment picks", () => {
    it("picks each kind separately and submits both", async () => {
      const user = userEvent.setup();
      const onSubmit = renderPicker({ count: 2, murderCount: 1 });
      const murder = screen.getByRole("group", { name: "Murder picks" });
      const banish = screen.getByRole("group", { name: "Banishment picks" });
      await user.click(within(murder).getByRole("button", { name: "Alice Smith" }));
      // Alice can't also be banished.
      expect(within(banish).getByRole("button", { name: "Alice Smith" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Submit Prediction" })).toBeDisabled();
      await user.click(within(banish).getByRole("button", { name: "Bob Jones" }));
      await user.click(screen.getByRole("button", { name: "Submit Prediction" }));
      expect(onSubmit).toHaveBeenCalledWith(["a", "b"], ["a"]);
    });

    it("sums up a saved prediction by kind", () => {
      renderPicker({ count: 2, murderCount: 1, initialPicks: ["a", "b"], initialMurderIds: ["a"], hasSaved: true });
      expect(screen.getByText(/You have predicted/)).toHaveTextContent("You have predicted Alice will be murdered and Bob will be banished.");
    });

    it("only offers murderable players (Faithfuls) as murder picks", async () => {
      const user = userEvent.setup();
      // Bob is a Traitor, so he can only be banished.
      const onSubmit = renderPicker({ count: 2, murderCount: 1, murderableIds: new Set(["a", "c"]) });
      const murder = screen.getByRole("group", { name: "Murder picks" });
      const banish = screen.getByRole("group", { name: "Banishment picks" });
      expect(within(murder).queryByRole("button", { name: "Bob Jones" })).not.toBeInTheDocument();
      expect(within(murder).getAllByRole("button")).toHaveLength(2);
      await user.click(within(murder).getByRole("button", { name: "Cara Lee" }));
      await user.click(within(banish).getByRole("button", { name: "Bob Jones" }));
      await user.click(screen.getByRole("button", { name: "Submit Prediction" }));
      expect(onSubmit).toHaveBeenCalledWith(["c", "b"], ["c"]);
    });

    it("drops a saved murder pick who has since been marked a Traitor", async () => {
      const user = userEvent.setup();
      renderPicker({ count: 2, murderCount: 1, initialPicks: ["b", "c"], initialMurderIds: ["b"], hasSaved: true, murderableIds: new Set(["a", "c"]) });
      await user.click(screen.getByRole("button", { name: "Update Prediction" }));
      const murder = screen.getByRole("group", { name: "Murder picks" });
      expect(within(murder).getAllByRole("button").every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
      expect(screen.getByRole("button", { name: "Save Prediction" })).toBeDisabled();
    });

    it("has only the murder section when nobody is banished", () => {
      renderPicker({ count: 1, murderCount: 1 });
      expect(screen.getByRole("group", { name: "Murder picks" })).toBeInTheDocument();
      expect(screen.queryByRole("group", { name: "Banishment picks" })).not.toBeInTheDocument();
    });
  });
});
