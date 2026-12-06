import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, {distance} from './worker.js';

test('face distance compares all descriptor dimensions',()=>{
  assert.equal(distance([0,0,0],[0,3,4]),5);
  assert.equal(distance([1,2],[1,2]),0);
});
test('API rejects cross-origin uploads',async()=>{
  const response=await worker.fetch(new Request('https://example.com/api/photos',{method:'POST',headers:{Origin:'https://other.example'}}),{});
  assert.equal(response.status,403);
});
