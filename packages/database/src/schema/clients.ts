import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { lifecycle } from './shared.ts';

export const clients = sqliteTable('client', {
  id: text('id').primaryKey(),
  clientNumber: text('client_number').notNull().unique(),
  clientCode: text('client_code'),
  legalName: text('legal_name').notNull(),
  displayName: text('display_name').notNull(),
  status: text('status').notNull(),
  currency: text('currency').notNull(),
  timezone: text('timezone').notNull(),
  billingEmail: text('billing_email'),
  billingAddress: text('billing_address'),
  poReference: text('po_reference'),
  /** Client tax identification (VAT / NIF / CNPJ / EIN), migration 0079. */
  taxId: text('tax_id'),
  paymentTermsDays: integer('payment_terms_days'),
  notes: text('notes'),
  version: integer('version').notNull().default(1),
  ...lifecycle,
});

export const clientContacts = sqliteTable('client_contact', {
  id: text('id').primaryKey(),
  clientId: text('client_id').notNull(),
  name: text('name').notNull(),
  email: text('email'),
  phone: text('phone'),
  role: text('role'),
  company: text('company'),
  location: text('location'),
  notes: text('notes'),
  contactType: text('contact_type').notNull().default('general'),
  isBillingContact: integer('is_billing_contact', { mode: 'boolean' }),
  isPrimary: integer('is_primary', { mode: 'boolean' }),
  /** Office of the client this contact works at; NULL = the client as a whole (migration 0104). */
  officeId: text('office_id'),
  // Migration 0103: NULL = active; archive never deletes the contact.
  archivedAt: text('archived_at'),
  version: integer('version').notNull().default(1),
  ...lifecycle,
});

/** Offices of a client (migration 0104): invoice address, tax id and main contact. Archived, never deleted. */
export const clientOffices = sqliteTable('client_office', {
  id: text('id').primaryKey(),
  clientId: text('client_id').notNull(),
  name: text('name').notNull(),
  billingAddress: text('billing_address').notNull(),
  taxId: text('tax_id'),
  defaultContactId: text('default_contact_id'),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  version: integer('version').notNull().default(1),
});
