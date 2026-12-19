-- tighten default privileges on public sequences

revoke all on all sequences in schema public from public, anon;
alter default privileges in schema public revoke all on sequences from public, anon;
