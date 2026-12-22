import { Avatar } from "@/components/people";

export function PeoplePicker({ people }: { people: { id: string; firstName: string; lastName: string }[] }) {
  return (
    <fieldset>
      <legend className="sr-only">People</legend>
      <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-card border border-line">
        {people.map((u) => (
          <li key={u.id}>
            <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
              <input type="checkbox" name="people" value={u.id} className="h-4 w-4 accent-slate-900" />
              <Avatar first={u.firstName} last={u.lastName} />
              <span className="min-w-0 truncate text-[15px]">{u.firstName} {u.lastName}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
