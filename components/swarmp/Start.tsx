"use client";

import { usePathname } from "next/navigation";
import { BookOpen, Sparkles } from "lucide-react";

import { ASSISTANT } from "@/lib/assistant";

import { askFor, skillsHere, useSkills } from "./Skills";
import type { Swarmp } from "./useSwarmp";
import { MODEL_KEY } from "./useSwarmp";

/** What people might ask on each page, the record pages first. */
const IDEAS: [RegExp, string[]][] = [
  [/^\/(assets|properties\/[^/]+\/assets)/, ["What would it cost to replace everything here?", "Which guarantees end this year?", "What has no price yet?"]],
  [/^\/properties\/(?!new)./, ["Who would this suit?", "Open six viewing slots here on Saturday morning", "Is anything due on this property?"]],
  [/^\/applicants\/(?!new)./, ["Find them somewhere to view", "Book them a viewing this week", "What have we said to them so far?"]],
  [/^\/listings\/./, ["Who's keenest on this one?", "Who else would it suit?", "Book the next viewing"]],
  [/^\/maintenance\/(?!new)./, ["Who can fix this?", "Book a visit for tomorrow at 10:00", "Text them an update"]],
  [/^\/reception\/(?!new)./, ["Write them a reply", "Add them as an applicant and find a match", "Give this to whoever's free"]],
  [/^\/legals\/(?!new)./, ["What's still missing on this tenancy?", "Has the deposit been protected?"]],
  [/^\/disposition\/(sales|lettings)$/, ["What did we sell or let this month?", "Which lettings have no move-in walkthrough?"]],
  [/^\/disposition\/(?!new)./, ["What's next on this offer?", "Message a colleague about this offer"]],
  [/^\/maintenance/, ["Which repairs are late?", "Log a repair", "Who has the most jobs open?"]],
  [/^\/reception/, ["What needs answering first?", "Add an enquiry from a phone call"]],
  [/^\/compliance/, ["Which certificates run out this month?", "Record a certificate from a PDF"]],
  [/^\/calendar/, ["What's on this week?", "Add a valuation on Friday at 14:00"]],
  [/^\/teamline/, ["What's waiting for me?", "Message a colleague"]],
  [/^\/(cornerstone\/)?docs/, ["Write a letter to a landlord", "Find a file"]],
  [/^/, ["What needs doing today?", "Which properties have no viewings booked?", "Which repairs are late?", "Write up this week for the office"]],
];

/** An empty conversation: what it can do, with things to try. */
export function Start({ swarmp, name, ready }: { swarmp: Swarmp; name: string; ready: boolean }) {
  const page = usePathname();
  const ideas = IDEAS.find(([at]) => at.test(page))![1];
  const { skills: all, browse } = useSkills();
  // On its own page there's no page to go by, so the first few.
  const own = page.startsWith("/swarmp");
  const skills = (own ? all : skillsHere(all, page)).slice(0, 3);
  const ask = (idea: string) => {
    let model: string | undefined;
    try {
      model = localStorage.getItem(MODEL_KEY) ?? undefined;
    } catch {}
    void swarmp.say(idea, [], page, model);
  };
  return (
    <div className="py-6 text-center">
      <Sparkles className="mx-auto h-7 w-7 text-ai-500" aria-hidden="true" />
      <h2 className="headline mt-4 text-2xl">What can I do for you, {name}?</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">{ready ? `${ASSISTANT} can look up and do anything in Tenurage you can. You approve each change before it's made.` : `${ASSISTANT} needs an AI key before it can answer. An admin can add one for Claude, OpenAI or Gemini to this deployment.`}</p>
      {ready ? (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {ideas.map((idea) => <button key={idea} type="button" onClick={() => ask(idea)} className="rounded-full border border-slate-200 px-3.5 py-2 text-sm text-slate-700 transition hover:border-slate-900">{idea}</button>)}
          {skills.map((s) => <button key={s.key} type="button" title={s.about} onClick={() => ask(askFor(s).trim())} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-3.5 py-2 text-sm text-slate-700 transition hover:border-slate-900"><BookOpen className="h-4 w-4 text-ai-500" aria-hidden="true" />{s.name}</button>)}
          {own ? <button type="button" onClick={() => browse((words) => ask(words.trim()))} className="rounded-full px-3.5 py-2 text-sm text-slate-700 underline underline-offset-4 hover:text-slate-900">All skills</button> : null}
        </div>
      ) : null}
    </div>
  );
}
