import {
  createStartHandler,
  defaultStreamHandler,
} from "@tanstack/react-start/server";

import { finalizeDocumentResponse } from "./server/document-response";

const handleRequest = createStartHandler(async (context) => {
  const result = await defaultStreamHandler(context);
  const response = "response" in result ? result.response : result;
  const updatedResponse = finalizeDocumentResponse(response, {
    status: null,
    cacheControl: null,
  });
  return "response" in result
    ? { ...result, response: updatedResponse }
    : updatedResponse;
});

export default {
  async fetch(request: Request): Promise<Response> {
    return handleRequest(request);
  },
};
