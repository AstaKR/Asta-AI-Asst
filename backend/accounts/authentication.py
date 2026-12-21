from rest_framework.authentication import SessionAuthentication


class BrowserSessionAuthentication(SessionAuthentication):
    """Session cookies for browsers only.

    The phone app sends "Authorization: Token ...". It can also carry a leftover sessionid cookie from sign-in,
    and then the session check would demand a CSRF token that an app has no way to send. When a token header is
    present, skip the session check and let TokenAuthentication handle the request.
    """

    def authenticate(self, request):
        if request.META.get("HTTP_AUTHORIZATION", "").lower().startswith("token "):
            return None
        return super().authenticate(request)
