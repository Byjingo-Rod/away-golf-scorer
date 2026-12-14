import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
const base=new URL('../../database/baseline/2026-11-02/',import.meta.url);
const catalog=JSON.parse(fs.readFileSync(new URL('catalog.json',base),'utf8'));

export async function openTestDatabase(upgrade=false,beforeUpgrade=null,throughMigration=null){
const db=new PGlite({extensions:{pgcrypto}});
try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema extensions;create extension pgcrypto with schema extensions;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean default false,raw_user_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.role() returns text language sql stable as $$select coalesce(current_setting('request.jwt.claim.role',true),'authenticated')$$;
 grant usage on schema auth to anon,authenticated,service_role;
 -- pg_net is managed infrastructure. These fail-closed shims permit DDL type
 -- resolution but cannot deliver a message or silently pretend to do so.
 create schema net;create table net._http_response(id bigint,status_code integer,content text);
 create function net.http_post(url text,body jsonb default '{}',params jsonb default '{}',headers jsonb default '{}',timeout_milliseconds integer default 1000) returns bigint language plpgsql as $$begin raise exception 'Network delivery disabled in baseline replay';end$$;`);
 await db.exec(fs.readFileSync(new URL('tables.sql',base),'utf8'));
 await db.exec(fs.readFileSync(new URL('functions.sql',base),'utf8'));
 await db.exec(fs.readFileSync(new URL('relations.sql',base),'utf8'));
 await db.exec(fs.readFileSync(new URL('access.sql',base),'utf8'));
 if(upgrade){if(beforeUpgrade)await beforeUpgrade(db);for(const name of fs.readdirSync(new URL('../../supabase/migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')&&(!throughMigration||n<=throughMigration)).sort())await db.exec(fs.readFileSync(new URL('../../supabase/migrations/'+name,import.meta.url),'utf8'));}
 return {db,catalog};
}catch(error){await db.close();throw error;}
}
