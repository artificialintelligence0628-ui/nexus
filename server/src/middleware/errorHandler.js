// Uniform error response shape across the whole API:
// { error: { code: "SOME_CODE", message: "human readable" } }
export function errorHandler(err, req, res, _next) {
  console.error("[error]", req.method, req.path, err);

  if (err.statusCode) {
    return res.status(err.statusCode).json({
      error: { code: err.code || "REQUEST_ERROR", message: err.message },
    });
  }

  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Something went wrong on our end." },
  });
}

export class ApiError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}
