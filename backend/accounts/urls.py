from django.urls import path

from . import views

urlpatterns = [
    path("auth/csrf/", views.CsrfView.as_view()),
    path("auth/register/", views.RegisterView.as_view()),
    path("auth/login/", views.LoginView.as_view()),
    path("auth/logout/", views.LogoutView.as_view()),
    path("auth/email/request/", views.EmailVerifyRequestView.as_view()),
    path("auth/email/verify/", views.EmailVerifyConfirmView.as_view()),
    path("auth/delete/", views.DeleteAccountView.as_view()),
    path("auth/password/change/", views.ChangePasswordView.as_view()),
    path("auth/password/reset/request/", views.PasswordResetRequestView.as_view()),
    path("auth/password/reset/confirm/", views.PasswordResetConfirmView.as_view()),
    path("auth/phone/request/", views.PhoneRequestView.as_view()),
    path("auth/phone/", views.MyPhoneView.as_view()),
    path("auth/me/", views.MeView.as_view()),
    path("push/register/", views.PushRegisterView.as_view()),
    path("preferences/", views.PreferenceView.as_view()),
    path("languages/", views.LanguagesView.as_view()),
]
