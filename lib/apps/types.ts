// Someone's own email and calendar in Google or Microsoft, as Swarmp uses them.

export type AppProvider = "google" | "microsoft";
export const isAppProvider = (p: string): p is AppProvider => p === "google" || p === "microsoft";

export interface MailLine {
  mailId: string;
  from: string;
  subject: string;
  when: string;
  preview: string;
}

export interface Mail extends MailLine {
  to: string;
  body: string;
  attachments: string[];
}

export interface NewMail {
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  /** The message this answers. Its own subject is used. */
  replyTo?: string;
  files: { name: string; type: string; bytes: Uint8Array }[];
}

export interface Appointment {
  title: string;
  start: Date;
  end: Date;
  allDay?: boolean;
  where?: string;
  with?: string[];
}
export interface NewAppointment extends Appointment {
  notes?: string;
  guests: string[];
}

export interface AppClient {
  findMail: (query: string, take: number) => Promise<MailLine[]>;
  readMail: (id: string) => Promise<Mail | null>;
  sendMail: (mail: NewMail) => Promise<void>;
  appointments: (from: Date, to: Date) => Promise<Appointment[]>;
  addAppointment: (a: NewAppointment) => Promise<void>;
}

/** What went wrong, in words for the person. `reconnect` when only signing in again will fix it. */
export class AppError extends Error {
  constructor(
    message: string,
    readonly reconnect = false,
  ) {
    super(message);
  }
}
