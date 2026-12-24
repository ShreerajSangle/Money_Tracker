import { Amount, Select } from "./money-fields";

const days: [string, string][] = [["1", "Monday"], ["2", "Tuesday"], ["3", "Wednesday"], ["4", "Thursday"], ["5", "Friday"], ["6", "Saturday"], ["7", "Sunday"]];

export function PaySettings({ payday, typical, cushion }: { payday: number; typical?: string; cushion?: string }) {
  return (
    <>
      <Select label="You’re paid every" name="payday" defaultValue={String(payday)} options={days} />
      <Amount label="A typical week’s pay" name="typical" defaultValue={typical} placeholder="450" hint="Only used to look ahead. Each payday you enter what really arrived." />
      <Amount label="Cushion" name="cushion" defaultValue={cushion} placeholder="100" hint="Money you never want to dip below. It’s left out of what you can spend." />
    </>
  );
}
