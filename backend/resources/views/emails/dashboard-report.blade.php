<div style="font-family: Segoe UI, Arial, sans-serif; color: #1f2937;">

    <h2 style="margin: 0 0 16px;">{{ config('app.name') }} — {{ $date }}</h2>

    @if (!empty($kpi))
        <table cellpadding="6" cellspacing="0" style="border-collapse: collapse; margin-bottom: 16px;">
            @foreach ($kpi as $label => $value)
                <tr>
                    <td style="border: 1px solid #ddd;"><strong>{{ $label }}</strong></td>
                    <td style="border: 1px solid #ddd;">{{ $value }}</td>
                </tr>
            @endforeach
        </table>
    @endif

    @if ($screenshotPath && file_exists($screenshotPath))
        <p><img src="{{ $message->embed($screenshotPath) }}" style="width:100%; max-width:1000px; border: 1px solid #ddd;"></p>
    @endif

    <p>
        <a href="{{ $dashboardUrl }}"
           style="display:inline-block; padding:10px 16px; background:#2563eb; color:#fff; text-decoration:none; border-radius:4px;">
            Mở dashboard
        </a>
    </p>

    <p style="color:#6b7280; font-size:12px;">
        Mail tự động từ {{ config('app.name') }} — không cần trả lời.
    </p>
</div>
