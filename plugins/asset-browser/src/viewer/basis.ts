/**
 * Basis' transcoder glues its functions together with `new Function`, which the rules of Mango Cloud's page forbid (and
 * the worker then never answers). The same glue, written out as Emscripten does it when it is told to do without.
 */

const INVOKER = 'let[args,invokerFnBody]=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);args.push(invokerFnBody);var invokerFn=newFunc(Function,args)(...closureArgs);'
const INVOKER_PLAIN = `var invokerFn=function(...given){
if(given.length!==argCount-2)throwBindingError("function "+humanName+" called with "+given.length+" arguments, expected "+(argCount-2));
var destructors=needsDestructorStack?[]:null;var first=isClassMethodFunc?1:2;var wired=[];
if(isClassMethodFunc)wired.push(argTypes[1]["toWireType"](destructors,this));
for(var i=2;i<argCount;++i)wired.push(argTypes[i]["toWireType"](destructors,given[i-2]));
var rv=cppInvokerFunc(cppTargetFunc,...wired);
if(needsDestructorStack)runDestructors(destructors);
else for(var i=first;i<argCount;++i)if(argTypes[i].destructorFunction!==null)argTypes[i].destructorFunction(wired[i-first]);
if(returns)return argTypes[0]["fromWireType"](rv)};`

const CALLER = 'var invokerFunction=newFunc(Function,params)(...args);'
const CALLER_PLAIN = `var invokerFunction=function(obj,func,destructorsRef,args){
var offset=0;var read=types.map(function(t){var v=t.readValueFromPointer(args+offset);offset+=t["argPackAdvance"];return v});
var rv=kind===1?new func(...read):kind===0?func.call(obj,...read):func.call(...read);
if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv)};`

export function withoutEval(js: string): string {
  return js.replace(INVOKER, () => INVOKER_PLAIN).replace(CALLER, () => CALLER_PLAIN)
}
