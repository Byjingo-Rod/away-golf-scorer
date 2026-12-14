import assert from 'node:assert/strict';
import {chooseSetupGroup,setupSignInUrl,signInReturnMessage} from '../products/golf-event-scorer-assets/invitation-routing.mjs';
const groups=[{id:'ward'},{id:'carey-test'}],base='https://app.golfeventscorer.com/groups.html';
assert.equal(chooseSetupGroup(groups,base+'?group=carey-test','ward','ward'),'carey-test');
assert.equal(chooseSetupGroup(groups,base+'?group=unavailable','ward','ward'),'');
assert.equal(chooseSetupGroup(groups,base,'','ward'),'ward');
assert.equal(chooseSetupGroup(groups,base+'?group=ward','carey-test','carey-test'),'ward');
assert.equal(setupSignInUrl(base+'?group=carey-test#access_token=secret'),base+'?group=carey-test');
assert.equal(setupSignInUrl(base),base);
console.log('Passed: invitations override Ward, inaccessible targets never fall back and sign-in preserves customer without auth fragments.');

assert.match(signInReturnMessage(base+'?group=carey-test#error=access_denied&error_code=otp_expired'),/Request a fresh one/);
assert.match(signInReturnMessage(base+'?error=access_denied'),/did not sign you in/);
assert.equal(signInReturnMessage(base+'?group=carey-test#access_token=secret'),'');
