const assert=require('node:assert/strict');
const {LIST_ITEMS,LIST_TEXT,ORDER_FORMAT,cleanName}=require('./bot');
assert.ok(LIST_ITEMS.includes('canva')&&!LIST_ITEMS.includes('b'));
assert.match(LIST_TEXT,/DAFTAR LIST/); assert.match(ORDER_FORMAT,/FORMAT ORDER/);
assert.equal(cleanName('✦ CapCut ✦'),'capcut');
console.log('test ok');
