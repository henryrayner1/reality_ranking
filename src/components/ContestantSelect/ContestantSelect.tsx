import { Dropdown } from 'react-bootstrap';
import { type Contestant, type Show } from '../../utils/Constants';
import { getPredictionName } from '../../utils/util';

interface ContestantSelectProps {
  contestants: Contestant[];
  // Names follow the Predictions page: full names on Show.displayFullName
  // shows, otherwise first name / nickname.
  show?: Show | null;
  selectedContestantId: string | null;
  onChange: (contestantId: string | null) => void;
}

const ContestantSelect = ({ contestants, show, selectedContestantId, onChange }: ContestantSelectProps) => {
  const selected = contestants.find((c) => c.id === selectedContestantId);
  const nameOf = (c: Contestant) => getPredictionName(c, show);
  // Sorted by the name shown, so nicknames land where a reader expects.
  const sortedContestants = [...contestants].sort((a, b) =>
    nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' })
  );

  return (
    <div className="flex align-items-center">
      <h1 className="font-bold text-gray-800 pr-2">Highlight:</h1>
      <Dropdown>
        <Dropdown.Toggle variant="" id="contestant-select-dropdown" className="custom-button min-w-[13vw] max-w-[50vw] min-h-[2.5rem]">
          <span className="truncate min-w-0 flex-1 text-left">{selected ? nameOf(selected) : "All Contestants"}</span>
        </Dropdown.Toggle>
        <Dropdown.Menu className="z-50 max-h-[50vh] overflow-y-auto">
          <Dropdown.Item onClick={() => onChange(null)} className="m-0">
            All Contestants
          </Dropdown.Item>
          {sortedContestants.map((contestant) => (
            <Dropdown.Item key={contestant.id} onClick={() => onChange(contestant.id)} className="m-0">
              {nameOf(contestant)}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown>
    </div>
  );
};

export default ContestantSelect;
