import { ASSISTANT } from "@/lib/assistant";
import Link from "next/link";

import { Email, LegalPage, Section } from "@/components/Legal";
import { COMPANY } from "@/lib/company";
import { payPalEmail } from "@/lib/plans/plans";

export const metadata = { title: "Terms", description: "The agreement between your agency and Tenurage." };

const link = "font-medium text-slate-900 underline";

export default function TermsPage() {
  const payPal = payPalEmail() !== null;
  return (
    <LegalPage
      title="Terms"
      intro={<p>These terms are the agreement between your agency (&ldquo;you&rdquo;) and {COMPANY.name} (&ldquo;we&rdquo;) for using Tenurage. By creating an agency, you accept them for the business and confirm that you&apos;re allowed to.</p>}
    >
      <Section title="1. Who Tenurage is for">
        <p>Tenurage is for businesses, not consumers. You must be an estate or letting agency, a landlord who lets property as a business, or a similar property business, in the UK. Where these terms say your agency, they mean your business, whichever it is.</p>
      </Section>

      <Section title="2. Your account">
        <ul>
          <li>Give us accurate details and keep them up to date.</li>
          <li>Everyone needs their own sign-in. Keep passwords private, and remove people when they leave.</li>
          <li>You&apos;re responsible for what people do with your agency&apos;s accounts. Tell us quickly if you think someone else has got in.</li>
        </ul>
      </Section>

      <Section title="3. Charges">
        <p>While Tenurage is free, there is no charge, whichever plan you&apos;re on. If your agency joins in that time, we&apos;ll tell your admins at least 30 days before its plan has to be paid for. If it joins later, you pay from the start, and Billing says so. Either way, you won&apos;t be charged unless you agree, and you can close your account instead.</p>
        <p>Our <Link href="/pricing" className={link}>pricing page</Link> says what each plan includes and costs. These parts apply once you pay for one:</p>
        <ul>
          <li><strong>Paying.</strong> {payPal ? "Plans are paid by PayPal, a month in advance, and start once we've confirmed the payment. Nothing is taken by itself: we remind you before each month, and you can stop by not paying for the next one." : "Plans are paid by card, in advance, on the 1st of each month, through Stripe."} If you start part of the way through a month, you pay for the days left. {payPal ? "" : "An admin can cancel at any time in Billing, and the plan runs to the end of the month. "}We don&apos;t refund part of a month unless the law requires it.</li>
          <li><strong>Vouchers.</strong> A voucher takes money off your plan, for as long as it says. It doesn&apos;t cover your meter, can&apos;t be swapped for money, and is for the agency it was given to.</li>
          <li><strong>If a payment fails.</strong> {payPal ? "If a month isn't paid for by the 1st, we'll remind your admins." : "We'll tell your admins and try again."} After 14 days, {ASSISTANT} stops and nothing new can be added until it&apos;s paid. You can still read, change and download what you have.</li>
          <li><strong>Credits.</strong> Each plan includes credits for a calendar month, which pay for AI, texts and calls at the prices shown in Billing. A month you start part of the way through comes with a share of them. What you don&apos;t use isn&apos;t carried over or refunded.</li>
          <li><strong>Your meter.</strong> {payPal ? "While plans are paid by PayPal there is no meter, and " + ASSISTANT + " stops when your credits run out. With card payments, once" : "Once"} your credits run out, further use is added to your next bill at the same prices, up to the monthly limit an admin sets in Billing. If you set none, the limit is the price of your plan again. Work already under way when you reach the limit is finished, and messages people are waiting for, such as booking confirmations, still go out, so your meter can pass the limit by a small amount.</li>
          <li><strong>Changing plan.</strong> An admin can move to another plan at any time, as long as what you have fits inside it. Moving up starts at once, and you pay for the days left in the month. Moving down happens on the 1st of the next month.</li>
          <li><strong>Changing prices.</strong> We&apos;ll tell your admins at least 30 days before any price goes up.</li>
        </ul>
      </Section>

      <Section title="4. Texting people">
        <p>Swarmp Push sends texts and makes automated calls for you, in your agency&apos;s name. Texts and calls about properties can count as marketing, and an automated marketing call needs the person&apos;s consent to automated calls first. You are responsible for making sure that:</p>
        <ul>
          <li>the law lets you text each person, which usually means they have agreed to it, or came to you about a property and were given a clear chance to say no;</li>
          <li>your privacy policy tells people that you use Tenurage and an AI assistant to contact them;</li>
          <li>you act on any request to stop, however it reaches you. Swarmp Push does this itself when someone replies STOP.</li>
        </ul>
        <p>We provide the phone number Swarmp Push uses, and it stays ours. We may change or withdraw it if a phone network or regulator requires that, or when your account closes.</p>
      </Section>

      <Section title="5. AI">
        <p>{ASSISTANT}, Swarmp Push and Docs use AI, which can make mistakes. Check drafts before you use them, and check what {ASSISTANT} proposes before you approve it. Particulars you publish are your responsibility, including the material information the law requires. The dates and checklists in Compliance and Legals are reminders, and you are still responsible for what the law asks of you. Tenurage doesn&apos;t give legal advice, and doesn&apos;t draft tenancy agreements or legal notices.</p>
      </Section>

      <Section title="6. What you mustn't do">
        <ul>
          <li>Break the law, or use Tenurage to discriminate against, mislead or harass anyone.</li>
          <li>Upload information you have no right to use.</li>
          <li>Try to reach another agency&apos;s records, break or overload Tenurage, or get round its limits. If you find a security problem, tell us privately.</li>
          <li>Resell Tenurage or copy it to build a competing product.</li>
        </ul>
      </Section>

      <Section title="7. Your information and ours">
        <p>Your records stay yours. You let us use them only to provide, secure and support Tenurage. Tenurage itself, including its software, design and name, stays ours, and you may use it while these terms apply. If you send us ideas for it, we may use them freely.</p>
        <p>Each of us keeps the other&apos;s confidential information private, and uses it only for this agreement, unless the law requires otherwise.</p>
      </Section>

      <Section title="8. The service">
        <p>We&apos;ll provide Tenurage with reasonable skill and care. We don&apos;t promise that it will always be available or free of faults, or that a text will always arrive, because it depends on phone networks and other suppliers. Don&apos;t rely on it as your only record of an important appointment. We may change Tenurage, and we&apos;ll give you reasonable notice before removing something important.</p>
      </Section>

      <Section id="data" title="9. Personal information we handle for you">
        <p>For the people in your records, you are the controller and we are your processor under UK data protection law. This section is our contract about that.</p>
        <p><strong>What it covers.</strong> We store, organise, match, text, call and delete information so that you can manage homes, viewings, offers, tenancies, rent, repairs and what the law asks of you, for as long as you have an account and until we delete it afterwards. It is about the applicants, tenants, landlords, sellers, contractors and others you deal with: names, contact details, what they&apos;re looking for, budgets, offers, tenancies, rent and payments received, ownership, repairs, photos and records of homes, documents, notes, feedback, messages and what was said on calls. Don&apos;t put sensitive details, such as someone&apos;s health, in Tenurage.</p>
        <p><strong>Your clients stay yours.</strong> We don&apos;t market to the landlords, tenants, applicants or anyone else you add to Tenurage, or pass their details to anyone who would.</p>
        <p><strong>Your part.</strong> You make sure the law allows you to hold the information and give it to us, and that your instructions are lawful. You keep your rights and duties as controller.</p>
        <p><strong>Our part.</strong> We will:</p>
        <ul>
          <li>use the information only on your written instructions, including for transfers outside the UK, unless UK law requires otherwise, in which case we&apos;ll tell you first if we&apos;re allowed. These terms and what you do in Tenurage are your instructions. We&apos;ll tell you if we think one breaks data protection law;</li>
          <li>make sure everyone we allow to handle it must keep it confidential;</li>
          <li>keep appropriate technical and organisational security in place, as Article 32 of the UK GDPR requires;</li>
          <li>help you answer people who use their rights, and pass on any request that reaches us;</li>
          <li>help you meet your duties on security, breaches, impact assessments and consulting the Information Commissioner;</li>
          <li>tell you without undue delay after we learn of a breach affecting your information, with what we know about it;</li>
          <li>delete or return the information when the service ends, whichever you choose, and delete our copies unless UK law requires us to keep them;</li>
          <li>give you the information you need to show that this section is being followed, and allow and contribute to audits by you or an auditor you appoint. Please give reasonable notice and keep disruption low.</li>
        </ul>
        <p><strong>Our suppliers.</strong> You agree to us using the <Link href="/privacy#suppliers" className={link}>suppliers in our privacy policy</Link>. We&apos;ll tell you at least 14 days before adding or replacing one, so that you can object. If we can&apos;t settle your objection, you can close your account. We put equivalent data protection duties on each supplier by contract, and we answer to you for what they do.</p>
        <p><strong>Outside the UK.</strong> You agree that information may be handled where those suppliers work, including the United States, as long as a safeguard recognised by UK law is in place.</p>
      </Section>

      <Section title="10. Our responsibility to each other">
        <p>Nothing in these terms limits liability for death or personal injury caused by negligence, for fraud, or for anything else the law doesn&apos;t allow to be limited.</p>
        <p>Apart from that:</p>
        <ul>
          <li>neither of us is liable to the other for lost profit, lost business, or loss that wasn&apos;t a foreseeable result of the breach;</li>
          <li>our total liability to you in any 12 months is limited to £1,000 or what you paid us in those 12 months, whichever is more;</li>
          <li>we aren&apos;t liable for delays or failures caused by something outside our reasonable control.</li>
        </ul>
      </Section>

      <Section title="11. Ending the agreement">
        <p>You can stop at any time by emailing <Email /> from an admin&apos;s address. Ask us for a copy of your records before you go, or within 30 days of closing.</p>
        <p>We may end the agreement with 30 days&apos; notice. We may suspend or close an account at once if you seriously break these terms, or if we have to in order to protect people, other agencies or the service. We&apos;ll tell you why, unless the law stops us. After an account closes, we delete its records within 30 days.</p>
      </Section>

      <Section title="12. Changes to these terms">
        <p>We may change these terms. We&apos;ll tell your admins at least 30 days before an important change, unless the law requires it sooner. If you don&apos;t agree, you can close your account before it takes effect.</p>
      </Section>

      <Section title="13. The rest">
        <ul>
          <li>These terms, with our <Link href="/privacy" className={link}>privacy policy</Link>, are the whole agreement between us about Tenurage.</li>
          <li>Neither of us can transfer the agreement without the other&apos;s consent, which mustn&apos;t be unreasonably refused. We may transfer it to a business that takes over Tenurage if we tell you.</li>
          <li>If a court finds part of these terms invalid, the rest still applies. Not enforcing a term straight away doesn&apos;t give it up.</li>
          <li>Nobody other than you and us can enforce these terms.</li>
          <li>The law of England and Wales applies, and its courts deal with any dispute.</li>
        </ul>
      </Section>

      <Section title="Contact">
        <p>Email <Email />.</p>
      </Section>
    </LegalPage>
  );
}
