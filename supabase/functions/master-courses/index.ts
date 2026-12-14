import {handle} from './gateway.ts';
Deno.serve(req=>handle(req));
