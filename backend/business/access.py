from .models import BusinessMember


def get_membership(user) -> BusinessMember | None:
    """The user's business membership, or None."""
    if not user or not user.is_authenticated:
        return None
    return BusinessMember.objects.select_related("business__plan").filter(user=user).first()
