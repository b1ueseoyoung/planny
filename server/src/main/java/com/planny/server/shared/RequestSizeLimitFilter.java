package com.planny.server.shared;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

/**
 * 요청 본문이 한도를 넘으면 413으로 막는다. 인증보다 먼저 돌아서, 로그인하지 않은 사람도
 * 큰 본문으로 메모리를 쓰게 할 수 없다.
 *
 * <p>Content-Length가 한도를 넘으면 본문을 읽지 않고 바로 답한다. 길이가 없거나(chunked) 거짓이어도
 * 읽는 도중 한도를 넘으면 {@link PayloadTooLargeException}을 던진다.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
class RequestSizeLimitFilter extends OncePerRequestFilter {

    /** 인코딩, 끝 슬래시, 경로 변수(;)로 비슷하게 만든 주소는 일부러 맞지 않게 해서 기본 한도를 쓰게 한다 */
    private static final Pattern APP_DATA_PATH = Pattern.compile("/api/[A-Za-z0-9.]+/app-data");

    private final RequestSizeProperties properties;

    private final HandlerExceptionResolver exceptionResolver;

    RequestSizeLimitFilter(RequestSizeProperties properties,
            @Qualifier("handlerExceptionResolver") HandlerExceptionResolver exceptionResolver) {
        this.properties = properties;
        this.exceptionResolver = exceptionResolver;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        long limit = limitFor(request);
        long declared = request.getContentLengthLong();
        if (declared > limit) {
            reject(request, response, limit);
            return;
        }
        try {
            chain.doFilter(new LimitedRequest(request, limit), response);
        }
        catch (ServletException | IOException ex) {
            if (findTooLarge(ex) == null || response.isCommitted()) {
                throw ex;
            }
            reject(request, response, limit);
        }
    }

    private long limitFor(HttpServletRequest request) {
        // getRequestURI는 디코딩하지 않은 원래 주소라서 /app%2Ddata 같은 주소는 아래에 맞지 않는다
        boolean appData = APP_DATA_PATH.matcher(request.getRequestURI()).matches();
        return (appData ? properties.appDataMaxBodySize() : properties.maxBodySize()).toBytes();
    }

    private void reject(HttpServletRequest request, HttpServletResponse response, long limit) {
        exceptionResolver.resolveException(request, response, null, payloadTooLarge(limit));
    }

    static ApiException payloadTooLarge(long limit) {
        return new ApiException(HttpStatus.CONTENT_TOO_LARGE, "PAYLOAD_TOO_LARGE",
                "요청 본문이 너무 큽니다. " + describe(limit) + " 이하로 보내 주세요.");
    }

    private static String describe(long bytes) {
        return bytes >= 1024 * 1024 && bytes % (1024 * 1024) == 0 ? bytes / (1024 * 1024) + "MB"
                : bytes / 1024 + "KB";
    }

    /** 예외와 그 원인을 따라가며 한도 초과 예외를 찾는다 */
    static @Nullable PayloadTooLargeException findTooLarge(Throwable ex) {
        Throwable cause = ex;
        // 원인이 자기 자신을 가리키는 예외가 있어도 끝나도록 깊이를 제한한다
        for (int depth = 0; cause != null && depth < 20; depth++) {
            if (cause instanceof PayloadTooLargeException tooLarge) {
                return tooLarge;
            }
            cause = cause.getCause();
        }
        return null;
    }

    /** 읽은 바이트 수를 세다가 한도를 넘으면 예외를 던지는 요청 */
    private static final class LimitedRequest extends HttpServletRequestWrapper {

        private final long limit;

        private LimitedRequest(HttpServletRequest request, long limit) {
            super(request);
            this.limit = limit;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            return new CountingInputStream(super.getInputStream(), limit);
        }

        @Override
        public BufferedReader getReader() throws IOException {
            String encoding = getCharacterEncoding();
            Charset charset = encoding == null ? StandardCharsets.ISO_8859_1 : Charset.forName(encoding);
            return new BufferedReader(new InputStreamReader(getInputStream(), charset));
        }
    }

    private static final class CountingInputStream extends ServletInputStream {

        private final ServletInputStream delegate;

        private final long limit;

        private long count;

        private CountingInputStream(ServletInputStream delegate, long limit) {
            this.delegate = delegate;
            this.limit = limit;
        }

        @Override
        public int read() throws IOException {
            int value = delegate.read();
            if (value >= 0) {
                add(1);
            }
            return value;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            int read = delegate.read(buffer, offset, length);
            if (read > 0) {
                add(read);
            }
            return read;
        }

        private void add(int bytes) throws IOException {
            count += bytes;
            if (count > limit) {
                throw new PayloadTooLargeException(limit);
            }
        }

        @Override
        public boolean isFinished() {
            return delegate.isFinished();
        }

        @Override
        public boolean isReady() {
            return delegate.isReady();
        }

        @Override
        public void setReadListener(ReadListener readListener) {
            delegate.setReadListener(readListener);
        }
    }
}
