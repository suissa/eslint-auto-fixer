/* eslint-disable */

const MY_USER_NAME = 'JOHN_DOE'; // naming-convention (UPPER_CASE)
const greeting = 'Hello ' + MY_USER_NAME;

function sayHello(name) { // missing explicit return type
  if (name == null || name == undefined) { // eqeqeq + prefer-nullish-coalescing
    name = name || 'anonymous';
  }

  const message = `👋 ${name} possui idade ${42}`; // restrict-template-expressions (number literal)
  return message;
}

const computeResult = () => {
  const left = 2 + 2;
  const right = 10 - 4;
  const redundant = left + right === 10; // constant binary expression
  return redundant;
};

async function runAsyncStuff() {
  Promise.resolve('fire and forget'); // no-floating-promises
}

const payload: any = { // no-explicit-any
  id: '123',
  amount: '1000', // should be number
};

const maybeValue = payload.amount || 0; // prefer-nullish-coalescing

const result = sayHello(MY_USER_NAME);
console.log(greeting, result, computeResult(), maybeValue);

runAsyncStuff().catch(console.error);

