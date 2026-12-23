// The skills every agency starts with. A skill is a job written down the way
// it should be done; Swarmp reads it when the job comes up and follows it with
// whatever tools the person has. An agency can change one, turn it off or
// write its own (lib/skills/store.ts). To add one for everybody, add it here.

export interface ReadyMade {
  slug: string;
  name: string;
  /** What it's for and when to use it: all Swarmp sees until it opens the skill. */
  about: string;
  /** Pages it's offered on, from SKILL_PAGES. */
  pages: string[];
  steps: string;
}

export const SKILL_LIMITS = { name: 60, about: 300, steps: 8000 };

/** Where a skill can be offered. Swarmp can use any skill anywhere. */
export const SKILL_PAGES = { properties: "Properties", applicants: "Applicants", calendar: "Calendar", reception: "Reception", maintenance: "Maintenance", compliance: "Compliance", legals: "Legals", disposition: "Disposition", walkthroughs: "Walkthroughs", teamline: "Teamline", partners: "Partners", docs: "Docs" } as const;
export const isSkillPage = (p: string): p is keyof typeof SKILL_PAGES => Object.hasOwn(SKILL_PAGES, p);

export const READY_MADE: ReadyMade[] = [
  {
    slug: "deposit-report",
    name: "Deposit scheme report",
    about: "Puts together the evidence a deposit scheme asks for when a tenant disagrees with a deduction: move-in and move-out compared, each deduction with its photos and cost, and what's still missing.",
    pages: ["legals", "walkthroughs", "properties"],
    // What the schemes ask for: mydeposits' agent and landlord evidence checklist, rules of claiming for deductions, and
    // photo guide; DPS's "uploading your evidence" (40 MB a submission, 14 days) and "submitting evidence" (20 MB an email).
    steps: `Make one PDF that someone who has never seen the property can follow. The scheme decides from the evidence alone, so every claim needs something behind it.

1. Find the tenancy, then gather what Tenurage holds:
- the tenancy: names, dates, rent, deposit amount, scheme, when it was protected, and the signed agreement. If Tenurage doesn't say when it was signed or by whom, leave that for the office to fill in
- the move-in and move-out records, compared. If there aren't any, look in Docs for the inventory, check-in and check-out reports, and open them
- repairs reported during the tenancy, and any invoices, quotes, receipts, inspection reports and letters in Docs for this property
2. Ask, in one message, for whatever you can't find and need: each deduction the landlord wants and its cost, how old the item was, what the agreement says about it, and which scheme. Don't ask for anything you've already found.
3. Work through each deduction. Deductions put the landlord back where they would have been, never better off:
- Fair wear and tear isn't claimable. Allow for how long the tenancy was, who lived there, and the item's age, quality and condition at the start.
- Don't claim the full price of something new for something used. A usual way to work it out is cost, divided by how many years it should last, times the years it had left. Ask how many years, and show the sum. Never choose the figure yourself.
- Claim cleaning or decorating only for the part that needs it, and only back to how it was at the start.
- If the start and end don't show a difference, or there's nothing to show the cost, say so plainly. Leave the decision to the person.
4. Make the report with make_report, for this property, in this order:
- Summary: the tenancy, the deposit, the scheme, and the total claimed against the deposit
- Deductions: a table of each deduction, its cost, the allowance for wear and age, and the amount claimed, with the total added up
- One section for each deduction: what the agreement says (quote it), how it was at the start, how it was at the end, the cost and what proves it, and how the amount was worked out. Put the photo from the start and the photo from the end together, each with the room, the item and which date it is
- Rent owed, if it's claimed: what was due and paid, by month
- How the records were made: who took each one and when, whether it was locked and hasn't changed since, and who signed it and what they disagreed with
- What's attached or still to attach: the agreement, invoices, statements and letters, by file name
5. Then tell the person what's missing or weak, most important first, and that they should read it before sending it. The scheme gives a deadline when it asks for evidence, often 14 days, and nothing can be added afterwards: ask what theirs is and offer to put it in the Calendar.

Rules:
- State only what the records show. Only changes a person has confirmed count as changes. If Swarmp suggested others that nobody has confirmed, say how many, and that they aren't relied on.
- Something listed on one date and not on the other isn't proof that it's missing. Only a confirmed "missing" change is.
- Keep the wording neutral. Don't say what the scheme will decide, and don't give legal advice.
- Only use photos that support a deduction.
- Include what the tenant says too, if they've replied. Leaving it out weakens the report.`,
  },
  {
    slug: "landlord-update",
    name: "Landlord update",
    about: "Writes a landlord or seller an update on their property: viewings and what people said, offers, repairs, and what happens next.",
    pages: ["properties", "disposition"],
    steps: `1. Look at the property, its viewings and feedback, offers, open repairs, and anything due on it.
2. Write a short email, no more than 200 words:
- Start with the news that matters most to the owner
- Viewings since the last update: how many, and what people said, good and bad. Don't name applicants or say what they can afford
- Offers and where each one stands
- Repairs, and anything they need to decide or pay for
- What you'll do next, and when
3. If nothing much has happened, say so honestly and suggest one thing to try.
4. If the person has connected their email and you know the owner's address, propose sending it. Otherwise save it in Docs and give them the link.

Never promise a sale, a let or a price.`,
  },
  {
    slug: "arrange-repair",
    name: "Arrange a repair",
    about: "Takes a repair from reported to booked: finds the right partner, gives them the job, sets a visit and lets the tenant know.",
    pages: ["maintenance", "partners"],
    steps: `1. Open the repair, or log it if it isn't in Maintenance. Check the property for anything that bears on it, such as a gas certificate for a boiler.
2. If anyone could be in danger (gas, carbon monoxide, exposed wiring, flooding, no heating for someone vulnerable), say so first and treat it as an emergency.
3. Find partners with the right trade who cover the area. Prefer one who has worked on this property. Name your choice and why.
4. Propose together: giving them the job, the visit in the Calendar if a time is known, and a message to the partner with the address, the problem, and how to get in.
5. Once a time is agreed, propose a text to the tenant with the day, the time and who is coming. Give at least 24 hours' notice unless it's an emergency.
6. Finish with what's booked and what's still open.

Ask before agreeing to any cost. If the landlord has to approve it, offer to write to them.`,
  },
  {
    slug: "viewing-day",
    name: "Prepare a viewing day",
    about: "Gets a day of viewings ready: who is coming where and when, what each person wants, and what to have to hand.",
    pages: ["calendar", "applicants"],
    steps: `1. Ask which day only if it isn't clear. Look at that day's viewings and everything else in the Calendar.
2. For each viewing, in time order: the time, the address and postcode, who is coming and their number, what they're looking for, whether they've seen others with us, and two facts about the property they'll care about.
3. Point out problems: viewings too close together to travel between, someone booked twice, a property that has gone under offer, a slot with nobody in it, or a certificate that's out of date.
4. Suggest people who'd suit the empty slots, and propose having Swarmp Push fill them.
5. Save it in Docs as one page to print or read on a phone, and give the link.`,
  },
  {
    slug: "new-tenancy-check",
    name: "Check a new tenancy",
    about: "Goes through a tenancy before the keys are handed over and lists what's missing: checks, certificates, deposit and paperwork.",
    pages: ["legals", "compliance"],
    steps: `1. Look at the tenancy, the property, what's due on it in Compliance, and its files in Docs.
2. Go through: right to rent, written terms, the deposit and its protection, the gas, electrical and energy certificates, alarms, any licence, and the move-in record. Take the dates and rules from Tenurage, not from memory.
3. Give two short lists: what must be done before the keys are handed over, then what can follow, each with its date.
4. Open any certificate in Docs that isn't recorded, read its dates, and propose recording it.
5. Propose Calendar entries for what's left, and offer to message whoever is doing it.

Say what Tenurage shows is missing. Don't say whether the tenancy is legal.`,
  },
  {
    slug: "week-in-review",
    name: "Week in review",
    about: "Sums up the agency's week for the office: what happened, what's stuck and what matters next week.",
    pages: ["teamline"],
    steps: `1. Look at the numbers, the last week and the next week in the Calendar, offers, open repairs, enquiries still waiting, and what's due in Compliance and Legals.
2. Write one page:
- Three things that went well or moved on
- What's stuck, who has it, and since when. The oldest and most serious first
- What's due next week, by day
- One thing to change, if the records point to one
3. Save it in Docs, then offer to share it with everyone in Teamline.

Use real numbers and link to the records. Leave out anything you can't back up.`,
  },
];
