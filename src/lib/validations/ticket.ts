import { z } from "zod";

export const createTicketSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(3, "Subject must be at least 3 characters")
    .max(200, "Subject must be 200 characters or fewer"),
  body: z
    .string()
    .trim()
    .min(5, "Ticket body must be at least 5 characters")
    .max(10000, "Ticket body must be 10,000 characters or fewer"),
  sender: z
    .string()
    .trim()
    .min(1, "Sender email is required")
    .email("Enter a valid sender email address"),
  receivedAt: z
    .string()
    .trim()
    .min(1, "Received time is required")
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Enter a valid date and time",
    }),
});

export type CreateTicketInput = z.infer<typeof createTicketSchema>;
