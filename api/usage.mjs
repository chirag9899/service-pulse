import { exampleUsage } from '../example.mjs';
import { createHandler } from '../server.mjs';

export default createHandler(exampleUsage(), 'example');
