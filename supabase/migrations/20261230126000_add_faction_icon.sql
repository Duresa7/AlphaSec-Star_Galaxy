-- Which of the map's own icons a faction is shown with. Null leaves it to the app, so no stored
-- faction changes. The app keeps the list, and this accepts any name so that a newer version of it
-- can add icons without another migration.
alter table public.custom_factions add column if not exists icon text;
