// API pública de datos y componentes sin dependencias circulares.
export * from "./application";
export { useContactAppointmentOrigins } from "./infrastructure/contact-appointment-origins";
export * from "./infrastructure/supabase-oportunidades";
export * from "./infrastructure/supabase-lead-roles";
export * from "./infrastructure/supabase-lead-chatgpt-link";
export * from "./infrastructure/supabase-quote-catalogs";
export * from "./infrastructure/quote-review-tasks";
export * from "./ui/opportunity-edit-form";
