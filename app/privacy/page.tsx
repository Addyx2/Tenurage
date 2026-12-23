import { ASSISTANT } from "@/lib/assistant";
import Link from "next/link";

import { Email, LegalPage, Section } from "@/components/Legal";
import { COMPANY } from "@/lib/company";
import { payPalEmail } from "@/lib/plans/plans";

export const metadata = { title: "Privacy policy", description: "What personal information Tenurage holds, why, who sees it and your rights." };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      intro={<p>Tenurage is software for UK estate and letting agencies, run by {COMPANY.name} (&ldquo;we&rdquo;). This page says what personal information we hold, why, who else handles it, and what you can ask us to do.</p>}
    >
      <Section title="If an agency has texted you">
        <p>Estate and letting agencies use Tenurage to keep their records and to text people about viewings. If you&apos;re looking to rent or buy, or have got in touch with one, <strong>the agency decides what is held about you and why</strong>. It is the &ldquo;controller&rdquo; of your information, and we handle it on the agency&apos;s instructions.</p>
        <p>Ask the agency to see, correct or delete your details; its own privacy policy explains how it uses them. If you write to us instead, we&apos;ll pass your request to the agency. To stop the texts, reply <strong>STOP</strong>.</p>
        <p>An agency may hold your name, mobile, email, documents and photos to do with you, what you&apos;re looking for and your budget, its notes, where it got your details, whether you agreed to marketing, your enquiries, your viewings and feedback, the texts between you, and what was said to you and what you answered when Swarmp Push rang you, or when you rang the agency and spoke to its AI assistant (in writing; calls aren&apos;t recorded). If you rent a home through it, or own one it looks after, it may also hold your tenancy or ownership details, rent due and received, repairs, and checks the law asks it to make. It may also photograph a home it lets or sells, room by room, and list what&apos;s in it and what that would cost to buy again. It can share those rooms as a tour with anyone it gives the link to, without the list. If you move in, it may send you a link to look through that record and sign it. It then keeps the name you typed, what you wrote, the time, and your internet (IP) address and browser, to show later what was agreed. When you leave, it may compare photos from both days, and AI may suggest what has changed; people decide what counts. Some replies are written by an AI assistant called Swarmp Push, or by the name the agency has given it. It suggests viewings by comparing your budget, bedrooms and areas with the agency&apos;s properties. It can&apos;t accept an offer or decide whether you get a property: people at the agency do that.</p>
      </Section>

      <Section title="If you work at an agency that uses Tenurage">
        <p>For your own account, we are the controller. We hold:</p>
        <ul>
          <li><strong>Your account:</strong> name, work email, role, your mobile if an admin adds it, and your password in a scrambled form we can&apos;t read back.</li>
          <li><strong>Your use of Tenurage:</strong> when you last signed in, a record of changes you make with your internet (IP) address, your conversations with {ASSISTANT}, and your messages to colleagues in Teamline.</li>
          <li><strong>Walkthroughs you take:</strong> your name, the time, the camera&apos;s name and, if you allow it, where the phone was for each photo. They show that the photos were taken live, at the property.</li>
          <li><strong>What you send us,</strong> if you contact us.</li>
        </ul>
        <p>You give us this yourself, or an admin at your agency does when they add you. Without a name, email and password, we can&apos;t give you an account.</p>
      </Section>

      <Section title="Why we use it">
        <ul>
          <li><strong>To provide Tenurage</strong> to you and your agency, and to help when you contact us. We have a legitimate interest in providing the service your agency has signed up for. If you are the agency yourself, for example as a sole trader, it is our contract with you.</li>
          <li><strong>To keep it secure,</strong> find faults and prevent misuse. This is a legitimate interest of ours and of the agencies whose records we hold.</li>
          <li><strong>To meet legal duties,</strong> such as answering a lawful request.</li>
        </ul>
        <p>We don&apos;t sell personal information or use it for advertising.</p>
      </Section>

      <Section id="suppliers" title="Who else handles it">
        <p>These suppliers handle information for us, only to run Tenurage:</p>
        <ul>
          <li><strong>Vercel:</strong> hosts the site and app, in the United States, and stores the files agencies keep in Docs, in the UK.</li>
          <li><strong>Neon:</strong> hosts the database, in the United States.</li>
          <li><strong>Twilio:</strong> carries texts and automated calls, turns spoken answers into writing and provides phone numbers.</li>
          <li><strong>Yapily Connect:</strong> if your agency links its bank, reads the accounts it chooses, under its own authorisation from the Financial Conduct Authority. We keep money coming in, with the payer&apos;s name and reference, to match it to rent. We don&apos;t keep money going out, and can&apos;t move money.</li>
          <li><strong>Anthropic:</strong> provides the AI behind {ASSISTANT}, Swarmp Push&apos;s replies, drafting in Docs, and naming and comparing what&apos;s in walkthrough photos. It is sent the records, messages and files needed for each answer. Its business terms don&apos;t allow it to train its models on them.</li>
          <li><strong>OpenAI and Google (Gemini):</strong> other AIs {ASSISTANT} can use, when they&apos;re switched on for Tenurage and someone picks one, or when another isn&apos;t answering. They&apos;re sent the same kind of information. If an agency has {ASSISTANT} talk on the phone, OpenAI provides the voice: it hears the call, turns it into writing and speaks the answers.</li>
          <li><strong>postcodes.io:</strong> is sent a property&apos;s postcode, and nothing else, to find where it is on the map.</li>
          <li><strong>SerpApi:</strong> when it&apos;s switched on, is sent the words someone searches for to price an item in a walkthrough or in Assets.</li>
          {payPalEmail() ? <li><strong>PayPal:</strong> carries agencies&apos; payments for Tenurage. You pay from your own PayPal account, and it shows us your name, email address and payment. It uses what it collects as a controller, under its own privacy policy.</li> : null}
          <li><strong>Stripe:</strong> takes agencies&apos; payments for Tenurage. It&apos;s sent the agency&apos;s name and email address, and collects the card details itself; we never see the full number. It also uses what it collects as a controller, for example to prevent fraud and meet the law.</li>
          <li><strong>Resend:</strong> sends emails, such as password links.</li>
        </ul>
        <p>If you connect your own Google or Microsoft account, {ASSISTANT} uses your email and calendar there when you ask it to. What it looks up is sent to the AI that answers you, and isn&apos;t copied into your agency&apos;s records unless you ask for that. We keep the sign-in encrypted, never use this information for advertising, and delete the sign-in when you disconnect.</p>
        <p>If your agency connects Reapit, we copy its properties and applicants from Reapit using the access the agency gives us. We may also share information where the law requires it, or with a new owner if the business is sold, who would have to protect it in the same way.</p>
      </Section>

      <Section title="Information outside the UK">
        <p>Our suppliers handle information in the United States and may do so elsewhere. When personal information leaves the UK we rely on safeguards UK law recognises: UK government &ldquo;adequacy&rdquo; decisions, including the UK Extension to the EU-US Data Privacy Framework, or contract terms approved by the Information Commissioner. Ask us for a copy.</p>
      </Section>

      <Section title="How long we keep it">
        <ul>
          <li>Your account and your agency&apos;s records: while the agency uses Tenurage.</li>
          <li>When an agency asks us to close its account: we delete its records within 30 days of closing it. Copies in backups go when those backups expire.</li>
          <li>An applicant the agency deletes: removed from Tenurage at once, along with their texts.</li>
          <li>Emails to us: for up to two years after we last hear from you, unless we need them for a dispute.</li>
        </ul>
      </Section>

      <Section title="How we protect it">
        <p>Connections to Tenurage are encrypted. Passwords are stored in a form that can&apos;t be read back, and the credentials agencies give us for other systems are encrypted. Each agency sees only its own records. No system is perfectly secure: if something goes wrong that puts you at risk, we&apos;ll tell you or your agency, and the Information Commissioner where the law says so.</p>
      </Section>

      <Section title="Cookies">
        <p>We set one cookie, <code>tenurage_session</code>, when you sign in. It keeps you signed in for up to seven days, and Tenurage can&apos;t work without it. We don&apos;t use advertising or analytics cookies.</p>
      </Section>

      <Section title="Your rights">
        <p>You can ask us for a copy of your information, to correct or delete it, to limit how we use it, or to send it to you or someone else in a form they can use. You can also object to how we use it. These rights have some limits, which we&apos;ll explain if they apply. It&apos;s free, and we&apos;ll reply within one month, or tell you if a complicated request needs longer.</p>
        <p>Write to us at <Email />.</p>
      </Section>

      <Section title="Complaints">
        <p>If you&apos;re unhappy with how we&apos;ve handled your information, email <Email />. We&apos;ll acknowledge your complaint within 30 days, look into it without delay, and tell you what we found.</p>
        <p>You can also complain to the Information Commissioner at <a href="https://ico.org.uk/make-a-complaint/" className="font-medium text-slate-900 underline">ico.org.uk/make-a-complaint</a> or on 0303 123 1113.</p>
      </Section>

      <Section title="Changes">
        <p>We&apos;ll update this page when something changes, and tell agencies about anything important before it takes effect. The <Link href="/terms" className="font-medium text-slate-900 underline">terms</Link> cover how we handle information on an agency&apos;s behalf.</p>
      </Section>
    </LegalPage>
  );
}
